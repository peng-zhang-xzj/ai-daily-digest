/* Assemble the course site: render each lecture md -> html, inject the LECTURES array into template. */
const fs=require('fs');
const path=require('path');
const {render}=require('./render.cjs');
const {FIGS}=require('./figures.cjs');
const ROOT=process.env.COURSE_ROOT||path.resolve(__dirname,'..');
const MINE=path.join(ROOT,'mmllm-course-build/lectures');
const DAYONE=path.join(ROOT,'mmllm-course-expanded-dayone');
const DAYONE_FIGS=path.join(ROOT,'mmllm-course-illustrated-dayone');
// merge DayOne's illustrated figures via manifest.json: [{id,caption,svg:"file.svg"}]
(function loadDayOneFigs(){
  const mf=path.join(DAYONE_FIGS,'manifest.json');
  if(!fs.existsSync(mf))return;
  let man; try{man=JSON.parse(fs.readFileSync(mf,'utf8'));}catch(e){console.error('bad manifest',e.message);return;}
  const list=Array.isArray(man)?man:(man.figures||[]);
  let n=0;
  for(const m of list){
    const svgPath=path.join(DAYONE_FIGS,m.svg||(m.id+'.svg'));
    if(!fs.existsSync(svgPath)){console.error('missing svg for',m.id);continue;}
    FIGS[m.id]={cap:m.caption||'', svg:fs.readFileSync(svgPath,'utf8')};
    n++;
  }
  console.log('loaded',n,'DayOne figures');
})();
const cfg=JSON.parse(fs.readFileSync(path.join(ROOT,'mmllm-course-build/lectures.config.json'),'utf8'));
// id -> md path (mine vs DayOne); l8 falls back to placeholder until delivered
function mdPath(id){
  const mine=['l0','l5','l9','l10','lab'];
  if(mine.includes(id))return path.join(MINE,id+'.md');
  const d=path.join(DAYONE,id+'.md');
  if(fs.existsSync(d))return d;
  if(id==='l8')return path.join(MINE,'_l8_placeholder.md');
  throw new Error('missing md for '+id);
}
const objs=cfg.map(c=>{
  const md=fs.readFileSync(mdPath(c.id),'utf8');
  const {html}=render(md, FIGS);
  return `{id:${JSON.stringify(c.id)}, grp:${JSON.stringify(c.grp)}, kick:${JSON.stringify(c.kick)}, title:${JSON.stringify(c.title)}, lead:${JSON.stringify(c.lead)}, html:${JSON.stringify(html)}}`;
});
const arr='[\n'+objs.join(',\n')+'\n]';
let tmpl=fs.readFileSync(path.join(ROOT,'mmllm-course-build/template.html'),'utf8');
const BUILD=path.join(ROOT,'mmllm-course-build');
const SCRIPT_ANCHOR='<script>\n/* ============ COURSE CONTENT';
// NOTE: all replacements use a FUNCTION replacement so `$` in content/JS (e.g. ${...}, $&) is inserted literally.
function injectCss(css,label){ tmpl=tmpl.replace('</style>', ()=>'/* '+label+' */\n'+css+'\n</style>'); }
function injectJsBeforeMain(js,label){ tmpl=tmpl.replace(SCRIPT_ANCHOR, ()=>'<script>/* '+label+' */\n'+js+'\n</script>\n'+SCRIPT_ANCHOR); }
// 1) DayOne figure-theme.css (d1-* classes)
const themeCss=path.join(DAYONE_FIGS,'figure-theme.css');
if(fs.existsSync(themeCss)){ injectCss(fs.readFileSync(themeCss,'utf8'),'figure-theme.css'); console.log('injected figure-theme.css'); }
// 2) interactive widget bundles (JS + CSS) via manifests -> window.COURSE_WIDGETS
for(const man of ['dayone-widgets.json','daytwo-widgets.json']){
  const wmanPath=path.join(BUILD,man);
  if(!fs.existsSync(wmanPath))continue;
  const wman=JSON.parse(fs.readFileSync(wmanPath,'utf8'));
  if(wman.style&&fs.existsSync(path.join(BUILD,wman.style))) injectCss(fs.readFileSync(path.join(BUILD,wman.style),'utf8'),wman.style);
  if(wman.script&&fs.existsSync(path.join(BUILD,wman.script))) injectJsBeforeMain(fs.readFileSync(path.join(BUILD,wman.script),'utf8'),wman.script);
  console.log('injected '+man+' ('+(wman.widgets||[]).length+' widgets)');
}
injectCss(fs.readFileSync(path.join(BUILD,'code-terminal.css'),'utf8'),'code-terminal.css');
injectJsBeforeMain(fs.readFileSync(path.join(BUILD,'code-terminal.js'),'utf8'),'code-terminal.js');
const out=tmpl.replace('__LECTURES__', ()=>arr);
const dst=path.join(ROOT,'mmllm-course-build/staged-index.html');
fs.writeFileSync(dst,out);
console.log('staged ->',dst,'size',out.length,'lectures',cfg.length);
