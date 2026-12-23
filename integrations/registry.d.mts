interface Entry { id: string; base: URL }
export function discover(root?: URL): { byName: Map<string, Entry>; byId: Map<string, Entry> }
