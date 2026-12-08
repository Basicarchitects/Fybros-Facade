declare module 'rhino3dm/rhino3dm.module.js' {
  const rhino3dm: (opts?: { locateFile?: (p: string) => string }) => Promise<unknown>;
  export default rhino3dm;
}
declare module '*?url' { const url: string; export default url; }
