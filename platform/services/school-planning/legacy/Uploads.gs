const PERIODIC_UPLOAD_DOMAIN = 'bayanschool.edu.bh';
const PERIODIC_UPLOAD_FOLDER_ID = '1KSA8rHBT77JZqFE9dwcM6SJL5-z8Jmw7';
const PERIODIC_UPLOAD_LIMIT = 5 * 1024 * 1024;
const PERIODIC_UPLOAD_TYPES = {
  pdf: {mime: 'application/pdf', signature: [37, 80, 68, 70, 45]},
  jpg: {mime: 'image/jpeg', signature: [255, 216, 255]},
  jpeg: {mime: 'image/jpeg', signature: [255, 216, 255]},
  png: {mime: 'image/png', signature: [137, 80, 78, 71, 13, 10, 26, 10]}
};
const PERIODIC_UPLOAD_SCOPE_ERROR =
  'Uploads are paused because the upload folder’s school-only Viewer access could not be verified. Contact the portal administrator.';
const PERIODIC_UPLOAD_FIELDS = 'id,name,mimeType,size,webViewLink,parents,appProperties,trashed';

function periodicUploadUser_() {
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  if (!email.endsWith('@' + PERIODIC_UPLOAD_DOMAIN)) throw new Error('Sign in with your Bahrain Bayan School account to upload files.');
  return email;
}

function periodicUploadFile_(request) {
  const message = 'Choose a PDF, JPEG or PNG file up to 5 MB.';
  const name = String(request.name || '').trim();
  const extension = name.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  const type = Object.prototype.hasOwnProperty.call(PERIODIC_UPLOAD_TYPES, extension) && PERIODIC_UPLOAD_TYPES[extension];
  if (!type || name.length > 150 || /[/\\\x00-\x1f\x7f]/.test(name) ||
      (request.mimeType && request.mimeType !== type.mime)) throw new Error(message);
  const base64 = request.base64;
  if (typeof base64 !== 'string' || !base64.length || base64.length % 4 ||
      base64.length > Math.ceil(PERIODIC_UPLOAD_LIMIT / 3) * 4 || /[^A-Za-z0-9+/=]/.test(base64) ||
      /=/.test(base64.replace(/={1,2}$/, ''))) throw new Error(message);
  let bytes;
  try { bytes = Utilities.base64Decode(base64); } catch (_) { throw new Error(message); }
  if (bytes.length > PERIODIC_UPLOAD_LIMIT ||
      !type.signature.every((value, index) => (bytes[index] & 255) === value && index < bytes.length)) {
    throw new Error(message);
  }
  return {name, mimeType: type.mime, bytes};
}

function periodicUploadViewer_(id) {
  let pageToken;
  let viewer;
  do {
    const page = Drive.Permissions.list(id, {
      supportsAllDrives: true, pageSize: 100, pageToken,
      fields: 'nextPageToken,permissions(id,type,role,domain,allowFileDiscovery,deleted,emailAddress,permissionDetails(inherited,inheritedFrom))'
    });
    for (const permission of page.permissions || []) {
      if (permission.deleted) continue;
      if (permission.type === 'user' && permission.role === 'owner' &&
          String(permission.emailAddress || '').toLowerCase().endsWith('@' + PERIODIC_UPLOAD_DOMAIN)) continue;
      if (viewer || permission.type !== 'domain' || permission.domain !== PERIODIC_UPLOAD_DOMAIN ||
          permission.role !== 'reader' || permission.allowFileDiscovery !== false) {
        throw new Error(PERIODIC_UPLOAD_SCOPE_ERROR);
      }
      viewer = permission;
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  if (!viewer) throw new Error(PERIODIC_UPLOAD_SCOPE_ERROR);
  return viewer;
}

function periodicUploadFolder_(id = PERIODIC_UPLOAD_FOLDER_ID) {
  try {
    const folder = Drive.Files.get(id, {supportsAllDrives: true, fields: 'id,mimeType,trashed,capabilities(canAddChildren)'});
    if (folder.trashed || folder.mimeType !== 'application/vnd.google-apps.folder' ||
        !folder.capabilities?.canAddChildren) throw new Error(PERIODIC_UPLOAD_SCOPE_ERROR);
    return {id, viewer: periodicUploadViewer_(id)};
  } catch (_) {
    throw new Error(PERIODIC_UPLOAD_SCOPE_ERROR);
  }
}

function reservePortalUploadId_() {
  return Drive.Files.generateIds({count: 1, space: 'drive'}).ids[0];
}

function writeVerifiedPortalUpload_(folder, id, file, metadata, afterQuarantine) {
  const options = {supportsAllDrives:true, fields:PERIODIC_UPLOAD_FIELDS};
  let saved;
  let created = false;
  try {
    saved = Drive.Files.create({id, name:file.name, mimeType:file.mimeType, parents:[folder.id],
      appProperties:metadata}, Utilities.newBlob(file.bytes,file.mimeType,file.name), options);
    created = true;
  } catch (_) {
    // A lost success response and a retry both resolve to the reserved file ID.
    try { saved = Drive.Files.get(id,options); } catch (_) {
      throw new Error('The file could not be uploaded. Your record was not updated. Retry the same save.');
    }
  }
  try {
    const currentFolder = periodicUploadFolder_(folder.id);
    const viewer = periodicUploadViewer_(saved.id);
    if (saved.id!==id || saved.trashed || saved.parents?.length!==1 || saved.parents[0]!==folder.id ||
        saved.mimeType!==file.mimeType || Number(saved.size)!==file.bytes.length ||
        Object.entries(metadata).some(([key,value])=>saved.appProperties?.[key]!==value) ||
        currentFolder.viewer.id!==folder.viewer.id || viewer.id!==currentFolder.viewer.id ||
        (viewer.permissionDetails?.length && !viewer.permissionDetails.some(detail=>
          detail.inherited && (!detail.inheritedFrom || detail.inheritedFrom===folder.id))) ||
        !/^https:\/\/drive\.google\.com\//.test(saved.webViewLink || '')) throw new Error(PERIODIC_UPLOAD_SCOPE_ERROR);
  } catch (error) {
    if (created) {
      try {
        Drive.Files.update({trashed:true},id,null,{supportsAllDrives:true});
        afterQuarantine();
      } catch (cleanupError) {
        console.error('Could not quarantine unverified upload '+id+': '+cleanupError.message);
      }
    }
    throw new Error(PERIODIC_UPLOAD_SCOPE_ERROR);
  }
  return {id:saved.id,url:saved.webViewLink,name:saved.name,mimeType:saved.mimeType,size:Number(saved.size)};
}

// Called only from an authenticated, record-specific save handler. The adapter runs under this lock.
function savePeriodicAttachment_(request, recordKey, adapter) {
  const email = periodicUploadUser_();
  if (!request || !/^[a-z0-9_-]{16,80}$/i.test(request.requestId || '')) {
    throw new Error('The upload request expired. Select the file again and retry.');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('Another save is in progress. Please retry.');
  try {
    adapter.assertCanEdit(email, recordKey);
    const file = periodicUploadFile_(request);
    const folder = periodicUploadFolder_();
    const digest = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, file.bytes));
    const fingerprint = JSON.stringify([email, recordKey, folder.id, file.name, file.mimeType, digest]);
    let receipt = adapter.readReceipt(recordKey, request.requestId);
    if (receipt && receipt.fingerprint !== fingerprint) throw new Error('This upload request was already used. Select the file again.');
    if (!receipt) {
      const id = reservePortalUploadId_();
      receipt = {id, fingerprint};
      adapter.reserve(recordKey, request.requestId, receipt);
    }
    const attachment = writeVerifiedPortalUpload_(folder, receipt.id, file,
      {portalUpload: request.requestId, contentDigest: digest}, () => {
        adapter.reserve(recordKey, request.requestId, {fingerprint, id: reservePortalUploadId_()});
      });
    try {
      return adapter.commit(recordKey, request.requestId, attachment);
    } catch (_) {
      throw new Error('The file was checked, but the record save could not be confirmed. Retry the same save.');
    }
  } finally {
    lock.releaseLock();
  }
}

// Run from the Apps Script editor. Uses only synthetic records and never updates school records.
function testPeriodicUploads_() {
  const email = periodicUploadUser_();
  const properties = PropertiesService.getScriptProperties();
  const config = JSON.parse(properties.getProperty('COVER_PORTAL_STORE') || '{}');
  const assertCanEdit = (actor, key) => {
    if (!/^upload-test:(pdf|png)$/.test(key) || !config.editors?.includes(actor)) {
      throw new Error('Cover edit access is required to run the upload test.');
    }
  };
  assertCanEdit(email, 'upload-test:pdf');
  const receiptKey = (record, request) => 'periodic-upload:' + record + ':' + request;
  const adapter = {
    assertCanEdit,
    readReceipt: (record, request) => JSON.parse(properties.getProperty(receiptKey(record, request)) || 'null'),
    reserve: (record, request, receipt) => properties.setProperty(receiptKey(record, request), JSON.stringify(receipt)),
    commit(record, request, attachment) {
      const key = 'periodic-upload-record:' + record;
      const previous = JSON.parse(properties.getProperty(key) || 'null');
      if (previous?.request === request) return previous.attachment;
      properties.setProperty(key, JSON.stringify({request, attachment}));
      return attachment;
    }
  };
  const stream = 'BT /F1 18 Tf 50 100 Td (Periodic Table upload test) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 340 155] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n';
  const files = [
    ['pdf', Utilities.base64Encode(Utilities.newBlob(pdf).getBytes())],
    ['png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==']
  ];
  const results = files.map(([extension, base64]) => {
    const recordKey = 'upload-test:' + extension;
    const request = {name: 'Periodic Table sample.' + extension, base64,
      requestId: 'periodic-attachment-demo-v1-' + extension};
    const first = savePeriodicAttachment_(request, recordKey, adapter);
    const repeat = savePeriodicAttachment_(request, recordKey, adapter);
    if (first.id !== repeat.id || first.url !== repeat.url) throw new Error('The duplicate upload check failed.');
    return first;
  });
  console.log(JSON.stringify(results));
  return results;
}
