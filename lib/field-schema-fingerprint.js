const crypto=require('node:crypto');
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));return value;}
function fieldSchemaFingerprint(schema){const stable={...schema,fields:[...(schema.fields||[])].sort((a,b)=>a.id.localeCompare(b.id))};return crypto.createHash('sha256').update(JSON.stringify(canonical(stable))).digest('hex');}
module.exports={fieldSchemaFingerprint};
