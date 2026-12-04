function frozenMonth(month,now=new Date()){
 if(!/^\d{4}-\d{2}$/.test(month||''))return false;
 const [y,m]=month.split('-').map(Number);
 // 10日结束后，即次月11日北京时间00:00封账。
 return new Date(now).getTime()>=Date.UTC(y,m,10,16);
}
module.exports={frozenMonth};
