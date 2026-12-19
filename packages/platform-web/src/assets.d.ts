// Files Vite turns into modules (04 §1.5): `?url` gives a file's URL in the build, as a copy under
// assets/ (hls.js's transmuxer worker, PLY-01d). apps/web gets the same declaration from
// `vite/client`; this package has no Vite dependency of its own.
declare module '*?url' {
  const url: string;
  export default url;
}
