// Uses the current ZCode/DSH theme contract; no separate dashboard palette or shell.
export const styles = `
.artexPage { width:100%; height:100%; min-height:0; overflow:auto; box-sizing:border-box; padding:28px 32px; color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-base); font:13px/1.6 var(--ds-font-family-base,system-ui); }
.artexPage * { box-sizing:border-box; }
.artexPage h1 { font-size:20px; line-height:28px; font-weight:500; margin:0; }
.artexPage h2 { font-size:14px; font-weight:500; margin:0 0 12px; }
.artexPage h3 { font-size:13px; font-weight:500; margin:0 0 8px; }
.artexPage p { margin:6px 0 12px; }
.artexToolbar { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:24px; }
.artexActions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.artexPage button { appearance:none; font:inherit; padding:5px 12px; min-height:30px; border:.5px solid var(--dsw-alias-border-l2); border-radius:7px; background:var(--dsw-alias-bg-module-platform); color:var(--dsw-alias-label-primary); cursor:pointer; }
.artexPage button:hover { background:var(--dsw-alias-interactive-bg-hover); }
.artexPage button:disabled { opacity:.45; cursor:default; }
.artexPage button:focus-visible,.artexPage input:focus-visible,.artexPage textarea:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.artexPage button[data-primary] { background:var(--dsw-alias-label-primary); color:var(--dsw-alias-bg-base); }
.artexPage input,.artexPage textarea { width:100%; font:inherit; padding:8px 10px; border:.5px solid var(--dsw-alias-border-l2); border-radius:7px; color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-module-platform); }
.artexPage textarea { min-height:88px; resize:vertical; }
.artexPage label { display:grid; gap:6px; font-size:12px; color:var(--dsw-alias-label-secondary); }
.artexForm { display:grid; gap:16px; max-width:680px; }
.artexSection { margin:24px 0; padding-top:20px; border-top:.5px solid var(--dsw-alias-border-l2); }
.artexMuted { color:var(--dsw-alias-label-tertiary); font-size:12px; }
.artexError { color:var(--dsw-alias-state-error-primary); padding:10px 12px; border:.5px solid var(--dsw-alias-border-l2); border-radius:7px; margin-bottom:16px; white-space:pre-wrap; overflow-wrap:anywhere; }
.artexPage table { width:100%; border-collapse:collapse; text-align:left; }
.artexPage th { font-weight:400; color:var(--dsw-alias-label-tertiary); font-size:12px; }
.artexPage th,.artexPage td { padding:12px 8px; border-bottom:.5px solid var(--dsw-alias-border-l2); vertical-align:top; }
.artexPage tbody tr:hover { background:var(--dsw-alias-interactive-bg-hover); }
.artexTabs { display:flex; gap:20px; border-bottom:.5px solid var(--dsw-alias-border-l2); margin-bottom:20px; overflow-x:auto; }
.artexPage .artexTab { background:none; border:0; border-radius:0; padding:8px 0; white-space:nowrap; color:var(--dsw-alias-label-secondary); }
.artexPage .artexTab[aria-selected=true] { border-bottom:2px solid var(--dsw-alias-label-primary); color:var(--dsw-alias-label-primary); }
.artexSplit { display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:20px; }
.artexDetail { border-left:.5px solid var(--dsw-alias-border-l2); padding-left:20px; overflow-wrap:anywhere; }
.artexGraph { overflow:auto; min-height:260px; }
.artexGraph line { stroke:var(--dsw-alias-border-l3); stroke-width:1.5; }
.artexGraph rect { fill:var(--dsw-alias-bg-module-platform); stroke:var(--dsw-alias-border-l2); }
.artexGraph g[aria-selected=true] rect { stroke:var(--dsw-alias-brand-primary); stroke-width:2; }
.artexGraph text { fill:var(--dsw-alias-label-primary); font:12px var(--ds-font-family-base,system-ui); }
.artexGraph g { cursor:pointer; }
.artexList { display:grid; gap:12px; }
.artexItem { padding:12px 0; border-bottom:.5px solid var(--dsw-alias-border-l2); overflow-wrap:anywhere; }
.artexPage pre { white-space:pre-wrap; overflow-wrap:anywhere; font:12px/1.7 var(--ds-font-family-code,monospace); }
.artexStats { display:flex; gap:28px; flex-wrap:wrap; margin:12px 0 20px; color:var(--dsw-alias-label-secondary); }
.artexEmpty { padding:48px 0; color:var(--dsw-alias-label-tertiary); }
.artexSearch { max-width:320px; margin-bottom:16px; }
@media(max-width:850px) { .artexPage { padding:20px 16px; } .artexSplit { grid-template-columns:1fr; } .artexDetail { border-left:0; padding-left:0; border-top:.5px solid var(--dsw-alias-border-l2); padding-top:16px; } }
`
