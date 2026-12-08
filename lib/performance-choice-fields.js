// The Feishu choices and sync values share the existing, approved score catalogue.
const rules=require('../public/js/score-rules');
const unique=values=>[...new Set(values.filter(value=>typeof value==='string'&&value.trim()))];
const palette={剪辑:'Blue',AE动效:'Purple',AI类:'Green',拍摄:'Orange'};
const gradeColors={S:'Carmine',A:'Purple',B:'Blue',C:'Green',D:'Yellow',E:'Wathet',F:'Gray'};
const difficultyColor=name=>/三级/.test(name)?'Orange':/二级/.test(name)?'Purple':/一级/.test(name)?'Wathet':/全天/.test(name)?'Turquoise':/半天/.test(name)?'Green':'Gray';
const definitions=[
 {name:'制作内容',type:'select',multiple:false,options:unique(rules.map(rule=>rule.content)).map(name=>({name,hue:palette[rules.find(rule=>rule.content===name).productType]||'Gray',lightness:'Lighter'}))},
 {name:'难度分级',type:'select',multiple:false,options:unique(rules.map(rule=>rule.difficulty)).map(name=>({name,hue:difficultyColor(name),lightness:'Lighter'}))},
 {name:'等级',type:'select',multiple:false,options:['S','A','B','C','D','E','F'].filter(name=>rules.some(rule=>rule.grade===name)).map(name=>({name,hue:gradeColors[name],lightness:'Lighter'}))},
];
function choice(name,value){
 const values=unique((Array.isArray(value)?value:[value]).map(value=>String(value??'').trim()));
 if(values.length>1)throw Error(name+'是单选，不能把多个值拼接同步');
 if(!values.length)return null;
 if(!definitions.find(field=>field.name===name)?.options.some(option=>option.name===values[0]))throw Error(name+'不在评分规则的固定选项内');
 return values[0];
}
module.exports={definitions,choice};
