import { create } from 'zustand';

const useAppStore = create((set, get) => ({
  apps: [
    { appId: 'tpt', displayName: 'TPT', description: 'School planning, timetables, cover, duties and observations' },
    { appId: 'principal-ed', displayName: "Principal'Ed", description: 'School administration dashboard' },
    { appId: 'tradeed', displayName: "Trade'Ed", description: "Trading workspaces for Trade'Ed and Crypto'Ed", supervised: true },
    { appId: 'dressed', displayName: "Dress'Ed", description: 'Organise your wardrobe and plan suitable outfits', supervised: true },
    { appId: 'researched', displayName: "Research'Ed", description: 'Collect, analyse and report research evidence', supervised: true },
    { appId: 'builder', displayName: 'Builder', description: 'Module configuration' }
  ],
  selectedApp: null,
  isLoading: false,
  error: null,

  initialize: async () => {
    set({ isLoading: false });
  },

  selectApp: (appId) => set({ selectedApp: appId }),
  deselectApp: () => set({ selectedApp: null }),
  getApp: (appId) => get().apps.find(a => a.appId === appId)
}));

export default useAppStore;
