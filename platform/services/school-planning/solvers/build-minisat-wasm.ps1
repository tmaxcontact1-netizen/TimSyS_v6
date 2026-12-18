param(
    [Parameter(Mandatory = $true)][string]$Source,
    [Parameter(Mandatory = $true)][string]$Output
)

$ErrorActionPreference = 'Stop'
$compiler = Get-Command emcc
$root = (Resolve-Path -LiteralPath $Source).Path
$buildSource = $Output + '.source'
New-Item -ItemType Directory -Force -Path $buildSource | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'minisat') -Destination $buildSource -Recurse -Force
$buildSource = (Resolve-Path -LiteralPath $buildSource).Path
foreach ($file in @('minisat/utils/Options.h', 'minisat/core/Solver.cc')) {
    $path = Join-Path $buildSource $file
    $contents = Get-Content -Raw -LiteralPath $path
    Set-Content -LiteralPath $path ($contents -replace '"(PRI[ui]64)', '" $1 ') -Encoding utf8
}
$typesHeader = Join-Path $buildSource 'minisat/core/SolverTypes.h'
$types = Get-Content -Raw -LiteralPath $typesHeader
Set-Content -LiteralPath $typesHeader ($types.Replace('friend Lit mkLit(Var var, bool sign = false);', 'friend Lit mkLit(Var var, bool sign);').Replace('(Var var, bool sign) { Lit p;', '(Var var, bool sign = false) { Lit p;')) -Encoding utf8
$systemSource = Join-Path $buildSource 'minisat/utils/System.cc'
$system = Get-Content -Raw -LiteralPath $systemSource
Set-Content -LiteralPath $systemSource ($system.Replace('double Minisat::memUsedPeak()', 'double Minisat::memUsedPeak(bool)')) -Encoding utf8
$sources = @(
    (Join-Path $PSScriptRoot 'minisat-wasm.cc')
    (Join-Path $buildSource 'minisat/core/Solver.cc')
    (Join-Path $buildSource 'minisat/utils/Options.cc')
    (Join-Path $buildSource 'minisat/utils/System.cc')
)
$flags = @('--use-port=zlib', '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=worker',
    '-sALLOW_MEMORY_GROWTH=1', '-sEXPORTED_FUNCTIONS=_malloc,_free', '-sEXPORTED_RUNTIME_METHODS=HEAP32')
& $compiler.Source -O3 -DNDEBUG -I $buildSource @sources @flags -o $Output
if ($LASTEXITCODE -ne 0) { throw "MiniSAT compilation failed ($LASTEXITCODE)." }
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination ($Output + '.LICENSE')
