// Data files, as tables to look at: each reader gives back what's in the
// file (see data/table.js), and nothing in a file is ever run. Kinds that
// can only be read by running them (Python's pickles) aren't here.

import { $t } from '@commonplace/words'
import { ROWS, finish } from './data/table.js'

const START = Buffer.from('894844460d0a1a0a', 'hex') // (how an HDF5 file begins)
const isHdf5 = (b) => [0, 512, 1024, 2048].some((at) => b.subarray(at, at + 8).equals(START))

// (Each reader loads the first time a file needs it.)
const READERS = {
  parquet: async (b) => (await import('./data/columnar.js')).readParquet(b),
  arrow: async (b) => (await import('./data/columnar.js')).readArrow(b),
  avro: async (b) => (await import('./data/columnar.js')).readAvro(b),
  jsonl: async (b) => (await import('./data/columnar.js')).readJsonLines(b),
  npy: async (b) => [(await import('./data/numpy.js')).readNpy(b)],
  npz: async (b) => (await import('./data/numpy.js')).readNpz(b),
  safetensors: async (b) => (await import('./data/numpy.js')).readSafetensors(b),
  dta: async (b) => (await import('./data/stata.js')).readStata(b),
  sav: async (b) => (await import('./data/spss.js')).readSpss(b),
  sas7bdat: async (b) => (await import('./data/sas.js')).readSas(b),
  xpt: async (b) => (await import('./data/sas.js')).readXpt(b),
  rds: async (b) => (await import('./data/r.js')).readR(b),
  mat: async (b) => (isHdf5(b) ? (await import('./data/hdf5.js')).readHdf5(b, 'mat') : (await import('./data/matlab.js')).readMatlab(b)),
  h5: async (b) => { if (!isHdf5(b)) throw new Error($t('This isn’t an HDF5 file. If it’s an older NetCDF file, save it as NetCDF 4 to view it here.')); return (await import('./data/hdf5.js')).readHdf5(b) }
}
const SAME_AS = { feather: 'arrow', arrows: 'arrow', pq: 'parquet', ndjson: 'jsonl', zsav: 'sav', rda: 'rds', rdata: 'rds', hdf5: 'h5', hdf: 'h5', he5: 'h5', nc4: 'h5' }

export const DATA_EXTS = [...Object.keys(READERS), ...Object.keys(SAME_AS)]

// The tables in a file, as they were read: [{ name, note, columns: [{ name,
// type, label, values }], total }].
export async function readData (bytes, ext) {
  const read = READERS[SAME_AS[ext] || ext]
  if (!read) throw new Error($t('This type of data file isn’t supported.'))
  try {
    return await read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  } catch (err) {
    // (A library's own words for a damaged file say little to anyone.)
    if (/[’.]$/.test(err?.message || '') && !/^(Unexpected|Invalid|parquet)/.test(err.message)) throw err
    throw new Error($t('This file couldn’t be read. It may be damaged.'))
  }
}

export { ROWS, finish }
