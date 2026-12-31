const test=require('node:test'),assert=require('node:assert/strict'),{lanes,fillBands,fitReceipts}=require('../public/js/schedule-spans');
test('a Monday release never adds a separate row below Wednesday and Thursday tasks',()=>{
 const bands=layout([{start:2,end:2},{start:2,end:2},{start:3,end:4}]);
 const result=fitReceipts(bands,2,66,20,[26,0,0,0,0,0,0],[86,66,60]);
 assert.equal(result.growth,0);
 assert.deepEqual(result.trim,[0,0,0]);
});
test('a tall leave day with several slips lets every adjacent card fill the extra height',()=>{
 const bands=layout([{start:1,end:1},{start:3,end:4}]);
 assert.deepEqual(fitReceipts(bands,1,60,23,Array(7).fill(0),[80,81],107),{growth:24,trim:[0,0]});
});
test('receipt space follows the bottom edge of a card, including its continuation dates',()=>{
 const bands=layout([{start:0,end:0},{start:0,end:1},{start:3,end:3}]);
 const result=fitReceipts(bands,2,60,20,[26,52,0,0,0,0,0],[80,60,60]);
 assert.deepEqual(result,{growth:52,trim:[0,52,0]});
 const single=layout([{start:0,end:0},{start:1,end:1}]);
 assert.deepEqual(fitReceipts(single,1,80,20,[26,0,0,0,0,0,0],[55,100]),{growth:0,trim:[26,0]});
});
function layout(items){const rows=lanes(items);return fillBands(rows,Math.max(...rows.map(item=>item.lane))+1);}
test('a single Thursday card fills the row alongside stacked Tuesday and a Tuesday-Wednesday span',()=>{
 const result=layout([{id:'modifyTue',start:1,end:1},{id:'edit',start:1,end:2},{id:'modifyThu',start:3,end:3}]);
 const thursday=result.find(item=>item.id==='modifyThu');assert.equal(thursday.topBand,0);assert.equal(thursday.bottomBand,1);
 const editing=result.find(item=>item.id==='edit');assert.equal(editing.topBand,1);assert.equal(editing.bottomBand,1);
});
test('elastic spans never overlap, change dates or leave an entirely free adjacent band',()=>{
 let seed=37;const rand=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 for(let run=0;run<250;run++){
  const input=Array.from({length:1+Math.floor(rand()*15)},(_,id)=>{const start=Math.floor(rand()*7);return{id,start,end:start+Math.floor(rand()*(7-start))};});
  const result=layout(input),count=Math.max(...result.map(item=>item.lane))+1,grid=Array.from({length:7},()=>Array(count).fill(null));
  for(const item of result){const original=input.find(i=>i.id===item.id);assert.equal(item.start,original.start);assert.equal(item.end,original.end);for(let d=item.start;d<=item.end;d++)for(let b=item.topBand;b<=item.bottomBand;b++){assert.equal(grid[d][b],null);grid[d][b]=item.id;}}
  for(const item of result)for(const band of [item.topBand-1,item.bottomBand+1])if(band>=0&&band<count)assert.ok(Array.from({length:item.end-item.start+1},(_,i)=>grid[item.start+i][band]).some(owner=>owner!==null));
 }
});
