// Where places are on a flat map of the world, 0 to 1 each way (Mercator).

export const RAD = Math.PI / 180
export const X = (lon) => (lon + 180) / 360
export const Y = (lat) => { const s = Math.sin(Math.max(-85, Math.min(85, lat)) * RAD); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
export const lonOf = (x) => x * 360 - 180
export const latOf = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD
export const EARTH = 40075016.7 // metres around
