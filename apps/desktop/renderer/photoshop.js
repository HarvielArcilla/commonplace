// What reads and writes Photoshop's files, loaded when it's needed. (Bundled,
// everything in it is under its default.)
export async function photoshop () { const m = await import('ag-psd'); return m.default || m }
