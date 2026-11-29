/** All Tabler icons, loaded once and only when a list uses an icon or the picker opens (a large chunk). */
export const tabler = $state<{ all: Map<string, { svg: string; tags: string }> | null }>({ all: null });
let loading: Promise<void> | null = null;
export const loadTabler = () =>
  (loading ??= import("virtual:tabler-all").then((m) => { tabler.all = new Map(m.default.map(([n, svg, tags]) => [n, { svg, tags }])); }));
