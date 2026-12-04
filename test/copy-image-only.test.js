const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('image export exposes copy only, with no download or obsolete fallback',()=>{
 const root=path.join(__dirname,'..');
 const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
 const js=fs.readFileSync(path.join(root,'public/js/view-export.js'),'utf8');
 assert.match(html,/copyImageToClipboard\(\)/);
 assert.doesNotMatch(html,/下载图片|exportImage\(\)/);
 assert.doesNotMatch(js,/async function exportImage|请尝试导出图片/);
 assert.match(js,/navigator\.clipboard\.write/);
});
