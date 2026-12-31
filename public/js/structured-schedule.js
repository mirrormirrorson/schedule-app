(function initStructuredSchedule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ScheduleStructuredEditor = api;
})(typeof window !== 'undefined' ? window : globalThis, function createStructuredSchedule() {
  const KIND = 'structured-v1';
  const RULES = (typeof module === 'object' && module.exports ? require('./score-rules') : globalThis.ScheduleScoreRules).map(rule => ({ ...rule, links: [...new Set(rule.links || [])] }));
  const PRODUCTION_TYPES = ['剪辑', '拍摄', '修改'];
  const fullForm = entry => !entry.external || entry.schemaVersion===2;
  const duplicateMessage='该视频已在该排期中存在';
  let videoDialogState=null;
  function adjustRevisionHours(value,delta){return Math.max(0,Math.round(((Number(value)||0)+delta)*100)/100);}
  const points = typeof module === 'object' && module.exports ? require('./schedule-points') : globalThis.SchedulePoints;
  const currentScale = date => !date || (globalThis.SchedulePointView?.applies(date) ?? points?.applies?.(date) ?? true);
  const editorUsesPoints = () => currentScale(editorState?.entry.startDate || editorState?.options.date);
  function scoreForRule(rule, usePoints) {
    return usePoints || rule.retired ? rule.score : rule.score * 3 / 5;
  }
  function revisionScore(hours) {
    return points.itemPoints({productionType:'修改', expectedHours:hours});
  }
  function revisionLabel(item) {
    return item.expectedHours > 0 ? item.score + ' 分' : '—';
  }
  const PRODUCT_TYPES = ['剪辑', 'AE动效', 'AI类', '拍摄'];
  function selectableRules(productType,selectedId='') {
    return RULES.filter(rule=>rule.productType===productType&&(!rule.retired||rule.id===selectedId));
  }
  function currentRuleId(id) {return RULES.find(rule=>rule.id===id)?.retired?id+'-v2':id;}
  const DIFFICULTIES = ['无难度', '一级', '二级', '三级'];
  const SCORE_MAP = {
    无难度: { grade: 'D', score: 1 },
    一级: { grade: 'C', score: 2 },
    二级: { grade: 'B', score: 3.5 },
    三级: { grade: 'A', score: 5 },
  };
  const LOCAL_PROJECTS = [
    { id: 'demo-doubao', name: '豆包电商（本地样例）' },
    { id: 'demo-lanhuahuo', name: '蓝花火（本地样例）' },
    { id: 'demo-yihai', name: '益海嘉里（本地样例）' },
    { id: 'demo-taojinbi', name: '淘金币（本地样例）' },
    { id: 'demo-meituan', name: '美团黑钻（本地样例）' },
  ];
  const LOCAL_CONTACTS = [
    { userId: 'demo-zhangyajing', name: '张雅镜', department: '运营一部' },
    { userId: 'demo-linjunkai', name: '林俊凯', department: '运营一部' },
    { userId: 'demo-jianhuiyi', name: '简慧仪', department: '运营一部' },
    { userId: 'demo-jianglan', name: '江澜', department: '运营一部' },
    { userId: 'demo-jiajia', name: '嘉嘉', department: '运营一部' },
    { userId: 'demo-lulin', name: '鹿林', department: '运营一部' },
    { userId: 'demo-jingyi', name: '静仪', department: '运营一部' },
    { userId: 'demo-shuchang', name: '舒畅', department: '运营一部' },
  ];
  const DIFFICULTY_REFERENCE = [
    ['剪辑', '无难度剪辑', '视频拼接、微调修改', '单条', '1小时', ''],
    ['剪辑', '无难度剪辑', '信息流、简单口播', '60s-120s内', '1.5-2小时', ''],
    ['剪辑', '一级难度剪辑', '热点小视频、简单混剪', '60s-120s内', '2-3小时', ''],
    ['剪辑', '一级难度剪辑', '营销号视频', '60s-120s内', '3-5小时', 'https://www.xiaohongshu.com/explore/69bbcf24000000001a02e71e'],
    ['剪辑', '二级难度剪辑', '高要求营销号视频、高质感口播', '60s-180s内', '4-8小时', 'https://www.xiaohongshu.com/explore/69cf9da3000000002301291d'],
    ['剪辑', '二级难度剪辑', '实拍剧情', '60s-90s内', '6-8小时', 'https://www.bilibili.com/video/BV1NX95BQEmf/'],
    ['剪辑', '二级难度剪辑', '实拍 VLOG、实拍混剪', '60s-180s内', '6-8小时', ''],
    ['剪辑', '二级难度剪辑', '实拍 AE 包装', '60s', '7.5小时', 'https://www.xiaohongshu.com/explore/697c1301000000002202cc76'],
    ['剪辑', '二级难度剪辑', '类 TVC 剪辑（高质感高调性）', '60s', '8-12小时', ''],
    ['剪辑', '三级难度剪辑', 'TVC', '60s', '21-48小时', ''],
    ['AE动效', '一级难度动效', '简单 GIF 动画', '5s', '1小时', ''],
    ['AE动效', '一级难度动效', '简单二维动画', '10-30s', '3小时', 'https://www.xiaohongshu.com/explore/69a28eff000000001b01de77'],
    ['AE动效', '一级难度动效', '简单动效＋剪辑套版', '30-90s', '1小时', ''],
    ['AE动效', '二级难度动效', '简单 MG 动画', '30s以内', '3小时', ''],
    ['AE动效', '二级难度动效', '长篇二维动画', '1m', '7.5小时', ''],
    ['AE动效', '三级难度动效', '较为复杂 MG 动画', '60s', '10-12小时', ''],
    ['AE动效', '三级难度动效', '复杂 MG 动画', '60s', '21-36小时', ''],
    ['AI类', '一级难度 AI 制作', '热点 AI 小视频生成＋剪辑', '10-30s', '1-3小时', ''],
    ['AI类', '一级难度 AI 制作', '热点 AI 小视频生成＋动效＋剪辑', '10-30s', '2-3小时', ''],
    ['AI类', '二级难度 AI 制作', 'AI 视频生成＋AI 分镜图片＋剪辑', '10-30s', '6-8小时', 'https://www.xiaohongshu.com/explore/69bb6cb2000000002103ae3f'],
    ['AI类', '二级难度 AI 制作', 'AI 视频生成＋剪辑＋动效', '按比例', '按项目判断', ''],
    ['AI类', '三级难度 AI 制作', 'AI 全流程（2分钟以上或超过25个镜头）', '60s以上', '15-25小时', 'https://www.bilibili.com/video/BV114qMB4E65/'],
    ['拍摄', '一级难度拍摄', '1-3条，且当天完成', '当天', '自动判断', ''],
    ['拍摄', '二级难度拍摄', '4条及以上，且当天完成', '当天', '自动判断', ''],
    ['拍摄', '三级难度拍摄', '跨天、TVC 或复杂大型拍摄', '跨天/复杂项目', '管理员确认', ''],
  ];

  let editorState = null;
  let copyReviewState = null;

  function uid(prefix) {
    const random = Math.random().toString(36).slice(2, 9);
    return `${prefix}_${Date.now().toString(36)}_${random}`;
  }

  function cleanText(value) {
    return String(value == null ? '' : value).replace(/\r/g, '').trim();
  }

  function scoreForDifficulty(difficulty) {
    return SCORE_MAP[difficulty] || SCORE_MAP['无难度'];
  }

  function newItem(seed = {}, usePoints = true, saved = false) {
    const rule = RULES.find(rule => rule.id === seed.ruleId);
    const difficulty = rule ? rule.difficulty : (seed.difficulty || '无难度');
    const automatic = rule || scoreForDifficulty(difficulty);
    // A stored revision never inherits the draft SKU's score.
    const revision = seed.productionType === '修改';
    let score = rule ? scoreForRule(rule,usePoints) : Number.isFinite(Number(seed.score)) ? Number(seed.score) : automatic.score;
    // Reading or moving an existing draft must not reprice it at a week boundary.
    // Accept a snapshot only if it matches one of the two approved scales.
    if (saved && seed.id && rule && seed.grade === rule.grade && !seed.manualScore &&
        [rule.score,scoreForRule(rule,false)].includes(Number(seed.score))) score = Number(seed.score);
    if (revision) score = usePoints ? revisionScore(seed.expectedHours) : saved ? Number(seed.score) || 0 : 0;
    return {
      id: cleanText(seed.id) || uid('vi'),
      ruleId: cleanText(seed.ruleId),
      videoId: cleanText(seed.videoId),
      shootingQuantity: seed.productionType==='拍摄'?Math.max(1,Math.trunc(Number(seed.shootingQuantity)||seed.shootingVideos?.length||1)):undefined,
      shootingVideos: seed.productionType === '拍摄' ? (Array.isArray(seed.shootingVideos) && seed.shootingVideos.length ? seed.shootingVideos : [{videoName:seed.videoName,videoId:seed.videoId}]).map(video => ({videoName:cleanText(video.videoName),videoId:cleanText(video.videoId)})) : undefined,
      expectedTime: cleanText(seed.expectedTime || rule?.hours || (rule?.productType === '拍摄' ? rule.duration : '')),
      expectedHours: Math.max(0, Number(seed.expectedHours) || 0),
      actualHours: Math.max(0, Number(seed.actualHours) || 0),
      remark: cleanText(seed.remark),
      evidence: Array.isArray(seed.evidence) ? seed.evidence.map(file => ({ id: cleanText(file.id), name: cleanText(file.name), size: Number(file.size) || 0 })) : [],
      productionType: PRODUCTION_TYPES.includes(seed.productionType) ? seed.productionType : '',
      videoName: cleanText(seed.videoName),
      productType: seed.productionType === '拍摄' ? '拍摄' : PRODUCT_TYPES.includes(seed.productType) ? seed.productType : '',
      difficulty,
      grade: rule ? rule.grade : cleanText(seed.grade) || automatic.grade,
      score,
      manualScore: false,
      nameConfirmed: seed.nameConfirmed !== false, referenceLocked:Boolean(seed.referenceLocked),
    };
  }

  function summary(entry) {
    if (!entry || !Array.isArray(entry.items)) return cleanText(entry && entry.note);
    const project = fullForm(entry) ? projectMatchFor(entry.projectName)?.name||cleanText(entry.projectName) || '未选择项目' : '外协';
    const groups = new Map(),shootingLines=[];
    const labels = { '修改': '改', '拍摄': '拍', '剪辑': '剪' };
    entry.items.forEach(item => {
      if(item.productionType==='拍摄'){shootingLines.push('拍'+(item.shootingQuantity||item.shootingVideos?.length||1)+'-'+(RULES.find(rule=>rule.id===item.ruleId)?.difficulty||item.difficulty||'待选择制作内容'));return;}
      const type = labels[item.productionType] || cleanText(item.productionType) || '剪';
      const videos = item.productionType === '拍摄' && item.shootingVideos?.length ? item.shootingVideos : [item];
      if(!groups.has(type)) groups.set(type,[]);
      groups.get(type).push(...videos.map(video=>cleanText(video.videoName)||'未填写名称'));
    });
    const order=['拍','剪','改'];
    const lines = [...groups].sort(([a],[b])=>order.indexOf(a)-order.indexOf(b)).map(([type,names])=>`${type}${names.length}-${names.map(name=>/^《.*》$/u.test(name)?name:`《${name}》`).join('、')}`);
    return [project,...shootingLines,...lines,...(fullForm(entry)?['对接人：'+(cleanText(entry.contact && entry.contact.name)||'未选择')]:[])].join('\n');
  }

  function projectNameFor(entry, note = '') {
    return projectMatchFor(entry?.projectName)?.name||cleanText(entry?.projectName) || cleanText(note || entry?.note).split('\n')[0].split(/[-－](?:改|拍|剪|口播|采访)/)[0] || '未命名项目';
  }
  function projectMatchFor(name){const key=cleanText(name).normalize('NFC'),manual=globalThis.ScheduleProjectMatches?.[key];if(manual)return manual;const matches=(globalThis.ScheduleProjectCatalog||[]).filter(p=>cleanText(p.name).normalize('NFC')===key);return matches.length===1?matches[0]:null;}

  // Use the old schedule's 30% fills on solid white, so vertical grid lines
  // behind a multi-day order cannot show through. The six familiar colors
  // are the rendered values of the original conditional formatting rules.
  const classicFills = new Map([
    ['#ef4444','#fac7c7'], ['#701a75','#d4bad5'], ['#f97316','#fdd5b9'],
    ['#fda4af','#fee4e7'], ['#eab308','#f9e8b4'], ['#881337','#dbb8c3'],
  ]);
  const projectPalette = [...classicFills.values(), '#fef3e1','#c8e4dd',
    '#efc7de','#d5e3f7','#efe4bc','#f8c0a8','#e2d2f5','#c9e4c8','#f3d1bf','#e6c5cf'];
  const projectKey = name => cleanText(name).normalize('NFC');
  const visibleProjectColors = new Map();
  const visibleProjectLabels = new Map();
  function ruleFill(raw) {
    const color=String(raw||'').toLowerCase();
    if(!/^#[0-9a-f]{6}$/.test(color))return null;
    return classicFills.get(color)||'#'+color.slice(1).match(/../g)
      .map(c=>Math.round((parseInt(c,16)*3+255*7)/10).toString(16)).join('');
  }
  function paletteOffset(key) {
    return [...key].reduce((h,c)=>(Math.imul(h,31)+c.codePointAt(0))>>>0,0)%projectPalette.length;
  }
  function configureProjectColors(names,rules=[]) {
    visibleProjectColors.clear();
    visibleProjectLabels.clear();
    const used=new Set(),labels=new Map();
    // Prefer the newest contract for the original color. Reserve rule colors
    // before assigning other projects; never match video titles or contacts.
    const keys=[...new Set(names.map(projectKey))].sort().reverse();
    for(const name of keys){
      const lookup=name.replace('小红书站外用增','小红书用增');
      const rule=rules.find(r=>r.text&&lookup.includes(r.text));
      const fill=ruleFill(rule?.color);
      if(fill&&!used.has(fill)){visibleProjectColors.set(name,fill);used.add(fill);}
      const label=lookup.match(/小红书用增|淘工厂|淘严选|小度住手|搜狗输入法|淘金币|DOU来|Chatterfly/i)?.[0];
      if(!label)continue;
      if(!labels.has(label))labels.set(label,[]);
      labels.get(label).push(name);
    }
    for(const [label,projects] of labels){
      const terms=projects.map(name=>name.match(/(\d{2}\.\d{1,2})-(\d{2}\.\d{1,2})$/));
      const sameYear=terms.every(t=>t&&t[1]===t[2]&&t[1].slice(0,2)===terms[0][1].slice(0,2));
      const short=projects.map((name,i)=>{
        if(projects.length===1)return label;
        const term=terms[i];
        if(!term)return name;
        if(sameYear)return label+'·'+Number(term[1].split('.')[1])+'月';
        return label+'（'+(term[1]===term[2]?term[1]:term[0])+'）';
      });
      if(new Set(short).size===projects.length)projects.forEach((name,i)=>visibleProjectLabels.set(name,short[i]));
    }
    let extra=0;
    for(const name of keys){
      if(visibleProjectColors.has(name))continue;
      const seed=paletteOffset(name);
      let fill;
      for(let i=0;i<projectPalette.length;i++){
        const candidate=projectPalette[(seed+i)%projectPalette.length];
        if(!used.has(candidate)){fill=candidate;break;}
      }
      for(let i=0;!fill&&i<128;i++){
        const candidate=hueColor((++extra*137.508)%360,.4+(extra%5)*.07,.836+(extra%7)*.012);
        if(!used.has(candidate))fill=candidate;
      }
      fill ||= projectPalette[seed];
      visibleProjectColors.set(name,fill);
      used.add(fill);
    }
  }
  function projectColor(name) {
    const key=projectKey(name);
    return visibleProjectColors.get(key)||projectPalette[paletteOffset(key)];
  }
  function hueColor(hue,s,l) {
    const a=s*Math.min(l,1-l),f=n=>{const k=(n+hue/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1));};
    return '#'+[f(0),f(8),f(4)].map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');
  }

  function isStructured(entry) {
    return Boolean(entry && typeof entry === 'object' && entry.kind === KIND && Array.isArray(entry.items));
  }

  function normalizeEntry(source = {}, usePoints = currentScale(source.startDate), saved = Boolean(source.orderId)) {
    const items = Array.isArray(source.items) && source.items.length ? source.items.map(item=>newItem(item,usePoints,saved)) : [newItem()];
    for(const item of items) if(item.productionType==='拍摄') {item.videoName='';item.videoId='';item.shootingVideos=[];}
    const entry = {
      kind: KIND,
      ...(source.schemaVersion === 2 ? {schemaVersion: 2, taskType: cleanText(source.taskType), startDate: cleanText(source.startDate), endDate: cleanText(source.endDate)} : {}),
      external: Boolean(source.external),
      orderId: cleanText(source.orderId) || uid('so'),
      projectSource: source.projectSource === 'temporary' ? 'temporary' : 'catalog',
      projectId: cleanText(source.projectId),
      projectName: cleanText(source.projectName),
      contact: {
        userId: cleanText(source.contact && source.contact.userId),
        name: cleanText(source.contact && source.contact.name),
        department: cleanText(source.contact && source.contact.department),
        departmentPath: cleanText(source.contact && source.contact.departmentPath),
        thirdDepartment: cleanText(source.contact && source.contact.thirdDepartment),
      },
      items,
      copiedFromOrderId: cleanText(source.copiedFromOrderId),
      createdAt: cleanText(source.createdAt) || new Date().toISOString(),
      updatedAt: cleanText(source.updatedAt) || new Date().toISOString(),
    };
    const matched=entry.projectSource==='temporary'?projectMatchFor(entry.projectName):null;
    if(matched){entry.projectId=matched.id;entry.projectSource='catalog';}
    entry.note = summary(entry);
    if (!fullForm(entry)) entry.items = entry.items.map(({ id, productionType, videoName, shootingVideos, shootingQuantity, ruleId, nameConfirmed }) => ({ id, productionType, videoName, shootingVideos, nameConfirmed }));
    else entry.items = entry.items.map(item => item.productionType === '修改' ? { id: item.id, productionType: '修改', videoName: item.videoName, videoId: item.videoId, productType:item.productType,ruleId:item.ruleId,difficulty:item.difficulty,referenceOnly:true,referenceLocked:item.referenceLocked,expectedTime:item.expectedTime,expectedHours: item.expectedHours, actualHours: item.actualHours, remark: item.remark, evidence: item.evidence, score: item.score, nameConfirmed: item.nameConfirmed } : item);
    return entry;
  }

  function cloneForCopy(source) {
    const original = normalizeEntry(source);
    const copy = normalizeEntry({
      ...original,
      orderId: uid('so'),
      copiedFromOrderId: original.orderId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      items: original.items.map(item => ({ ...item, score:undefined, ruleId:item.productionType==='修改'?item.ruleId:currentRuleId(item.ruleId), id: uid('vi'), videoId:item.videoId, shootingVideos:item.shootingVideos?.map(video=>({...video})), evidence: [], actualHours: 0, nameConfirmed: false })),
    }, true);
    copy.note = summary(copy);
    return copy;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function optionHtml(values, selected) {
    return values.map(value => `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(value)}</option>`).join('');
  }

  function placeholderOption(text, selected) {
    return `<option value="" disabled hidden${selected ? ' selected' : ''}>${escapeHtml(text)}</option>`;
  }

  function ruleOptionHtml(rule, selected, usePoints = true, referenceOnly = false) {
    const rating = referenceOnly ? '' : `<span class="rule-option-score">　${escapeHtml(rule.grade)} · ${escapeHtml(scoreForRule(rule,usePoints))} 分</span>`;
    return `<option value="${escapeHtml(rule.id)}"${rule.id === selected ? ' selected' : ''}><span class="rule-option-content">${escapeHtml(rule.content)}</span>${rating}</option>`;
  }

  function compactCardHtml(entry) {
    const normalized = normalizeEntry(entry);
    const pending = normalized.projectSource === 'temporary';
    const unconfirmed = normalized.items.some(item => item.nameConfirmed === false);
    const lines = summary(normalized).split('\n');
    const workLines=fullForm(normalized)?lines.slice(1,-1):lines.slice(1);
    const title=visibleProjectLabels.get(projectKey(lines[0]))||lines[0];
    const project=`<span class="structured-card-title">${escapeHtml(title)}${pending ? '<span class="structured-card-badge pending">待同步</span>' : ''}</span>`;
    const work=workLines.map(line=>{
      const match=normalized.schemaVersion===2&&line.match(/^([拍剪改]\d+)(.*)$/u);
      return `<span class="structured-card-work">${match?`<span class="structured-card-count">${escapeHtml(match[1])}</span>${escapeHtml(match[2])}`:escapeHtml(line)}</span>`;
    }).join('<br>');
    return `<div class="structured-card-names" title="${escapeHtml(lines[0])}">${project}${work?'-'+work:''}</div>` +
      (!fullForm(normalized) ? '' : `<div class="structured-card-contact">${escapeHtml(lines.at(-1))}</div>`) +
      (unconfirmed ? '<div class="structured-card-warning">待确认视频名称</div>' : '');
  }

  function videoField(video, index, slot = 0, shooting = false) {
    const external = !fullForm(editorState.entry);
    const suffix = shooting ? ' ' + (slot+1) : editorState.entry.items.length>1?' '+(index+1):'';
    const linked = !external && video.videoId;
    return `<div class="video-name-field">
      <div class="video-name-heading"><label for="work-video-${index}-${slot}">视频名称${suffix}</label>
      ${linked?`<button type="button" class="video-info-edit" data-action="editVideoInfo" title="修改名称、产品类型和制作内容" data-index="${index}">编辑视频信息</button>` : external?'':'<small>选已有视频，或输入后点「＋ 新增」</small>'}</div>
      <input id="work-video-${index}-${slot}" type="text" maxlength="120" placeholder="${external ? '填写视频名称' : '搜索已有视频，或输入新名称新增'}" value="${escapeHtml(video.videoName)}" data-action="videoName" data-index="${index}" data-slot="${slot}" autocomplete="off">${external ? '' : `<div class="video-name-results" data-video-results="${index}:${slot}"></div>`}</div>`;
  }

  function revisionEstimateHtml(item, index, automatic) {
    const hoursId = 'revision-hours-' + index;
    const estimate = `<div class="revision-estimate">
      <label for="${hoursId}">预计修改时间（小时）</label>
      <span class="revision-hours-stepper">
        <button type="button" data-action="hoursLess" data-index="${index}" aria-label="预计时间减少0.5小时">−</button>
        <input id="${hoursId}" type="number" min="0.1" step="any" data-action="expectedHours" data-index="${index}" value="${item.expectedHours || ''}" placeholder="如 0.5">
        <button type="button" data-action="hoursMore" data-index="${index}" aria-label="预计时间增加0.5小时">＋</button>
      </span></div>`;
    if (!automatic) return estimate;
    return `<div class="revision-billing">
      ${estimate}
      <label class="video-auto-field video-points">自动计分<output for="${hoursId}" data-revision-score aria-live="polite">${revisionLabel(item)}</output></label>
      <small class="revision-rate">含加班 · 每小时 2 分，半小时 1 分</small>
    </div>`;
  }

  function renderItem(item, index, canAdminOverride) {
    // Old orders keep their locked SKU; new choices only show the current catalogue.
    const external = !fullForm(editorState.entry), revision = item.productionType === '修改', shooting = item.productionType === '拍摄';
    const rule = RULES.find(rule => rule.id === item.ruleId);
    const grade = rule?.grade;
    const usePoints = editorUsesPoints();
    const score = rule && !revision ? item.score : null;
    const videoInput = shooting ? (editorState.entry.schemaVersion===2?'':`<label class="shooting-quantity">拍摄条数<div><button type="button" data-action="shootLess" data-index="${index}"${item.shootingQuantity === 1 ? ' disabled' : ''}>−</button><input type="number" min="1" step="1" value="${item.shootingQuantity}" data-action="shootCount" data-index="${index}" aria-label="拍摄条数"><button type="button" data-action="shootMore" data-index="${index}">＋</button></div></label>`) : videoField(item,index);
    const autoRevision = revision && usePoints && !external;
    const expectedInput = revision && !external ? revisionEstimateHtml(item,index,autoRevision) : '';
    const typeControl = editorState.entry.schemaVersion===2 ? '' : `<label>制作类型<select data-action="productionType" data-index="${index}">${placeholderOption('请选择制作类型',!item.productionType)}${optionHtml(PRODUCTION_TYPES, item.productionType)}</select></label>`;
    const removeControl = `<button type="button" class="video-remove" data-action="remove" data-index="${index}" aria-label="删除第${index + 1}项制作"${editorState.entry.items.length === 1 ? ' disabled' : ''}>×</button>`;
    const meta = external ? '' : `<div class="video-row-meta${shooting ? ' shooting-meta' : ''}">
      ${shooting ? '' : `<label>产品类型<select data-action="productType" data-index="${index}">${placeholderOption('请选择产品类型',!item.productType)}${optionHtml(PRODUCT_TYPES.filter(type => type !== '拍摄'),item.productType)}</select></label>`}
      <label>${autoRevision ? '初稿制作内容' : '制作内容'}<select data-action="ruleId" data-index="${index}"${!item.productType ? ' disabled' : ''}>${placeholderOption(item.productType?'请选择制作内容':'先选择产品类型',!item.ruleId)}${selectableRules(shooting ? '拍摄' : item.productType,item.ruleId).map(rule => ruleOptionHtml(rule,item.ruleId,usePoints,autoRevision)).join('')}</select></label>
      <label class="video-auto-field">难度分级<output>${escapeHtml(rule?.difficulty || '—')}</output></label>
      ${autoRevision ? '' : `<label class="video-auto-field video-points">分数<output>${revision ? '人工评分' : grade ? `<small>${escapeHtml(grade)}</small> ${escapeHtml(score)} 分` : '—'}</output></label>`}
      <label class="video-auto-field">${revision?'初稿参考时间':'预计时间'}<output>${escapeHtml(rule?.productType === '拍摄' ? rule.duration : rule?.hours || (rule?'待评估':'—'))}</output></label></div>`;
    if(!item.productionType) return `<article class="structured-item video-work-item" data-item-index="${index}"><div class="video-type-only">${typeControl}${removeControl}</div></article>`;
    if(shooting) return `<article class="structured-item video-work-item shooting-work-item" data-item-index="${index}"><div class="shooting-top-row${external ? ' external-shooting-row' : ''}">${typeControl}${videoInput}${meta}${removeControl}</div></article>`;
    return `<article class="structured-item video-work-item ${revision ? 'revision-work-item work-revision' : 'work-editing'}" data-item-index="${index}">
      <div class="production-video-names">${videoInput}</div>
      <div class="production-top-row${external ? ' external-production-row' : revision ? ' revision-top-row' : ''}${autoRevision ? ' auto-revision' : ''}">
      ${typeControl}${meta}${expectedInput}${removeControl}
      </div>
    </article>`;
  }

  function renderEditor() {
    if (typeof document === 'undefined' || !editorState) return;
    const modal = document.getElementById('structuredScheduleModal');
    if (!modal) return;
    const { entry, options } = editorState;
    const temporary = entry.projectSource === 'temporary';
    const projects = options.projects && options.projects.length ? options.projects : (globalThis.ScheduleProjectCatalog || []);
    const unified = entry.schemaVersion===2;
    const quantity=entry.taskType==='拍摄' ? entry.items[0].shootingQuantity||1 : entry.items.length;
    const taskControls=unified ? `<div class="task-order-controls">
      <div class="order-kind" role="group" aria-label="制作类型"><span>制作类型</span><div class="order-switch">
        ${PRODUCTION_TYPES.map(type=>`<button type="button" data-action="taskType" value="${type}" aria-pressed="${type===entry.taskType}"${options.mode==='edit'?' disabled':''}>${type}</button>`).join('')}
      </div></div>
      <div class="order-count"><span>条数</span><div class="structured-quantity">
        <button type="button" data-action="taskLess" aria-label="减少条数"${!entry.taskType||quantity<=1?' disabled':''}>−</button><strong>${quantity}</strong>
        <button type="button" data-action="taskMore" aria-label="增加条数"${!entry.taskType?' disabled':''}>＋</button>
      </div></div></div>` : '';
    modal.querySelector('[data-role="title"]').textContent = options.mode === 'edit' ? '编辑排班单' : '新增排班单';
    const last = entry.endDate && entry.endDate!==options.date ? ' 至 '+entry.endDate.slice(5) : '';
    const focus=last&&options.focusDate?'选中 '+options.focusDate.slice(5):'';
    modal.querySelector('[data-role="context"]').textContent = [options.personName, (options.date||'')+last,focus].filter(Boolean).join(' · ');
    const scrollBody=modal.querySelector('[data-role="body"]');
    const previousScroll=scrollBody.scrollTop;
    modal.querySelector('[data-role="body"]').innerHTML = `
      <section class="structured-shared-fields"${!fullForm(entry) ? ' style="display:none"' : ''}>
        <label class="structured-contact-field"><span class="contact-label-head"><span>对接人</span><button type="button" class="directory-refresh-link" data-action="refreshDirectory">更新通讯录</button><span data-role="directory-refresh-status" class="directory-refresh-status" aria-live="polite"></span></span>
          <input type="text" value="${escapeHtml(entry.contact.name)}" data-action="contact" placeholder="输入姓名搜索钉钉通讯录" autocomplete="off">
          <div class="structured-contact-results" data-role="contact-results"></div>
        </label>
        <label>所属部门<input type="text" value="${escapeHtml(entry.contact.departmentPath || entry.contact.department)}" readonly data-role="department" placeholder="选择对接人后自动显示"></label>
        <div class="structured-project-field"><label>项目<input data-action="projectSearch" autocomplete="off" value="${escapeHtml(temporary ? '' : entry.projectName)}" ${!entry.contact.userId || temporary ? 'disabled' : ''} placeholder="${entry.contact.userId ? '输入项目名称搜索并选择' : '请先选择对接人'}"></label><div class="structured-project-results" data-role="project-results"></div><button class="structured-missing-project" type="button" data-action="missingProject">${temporary ? '返回项目搜索' : '找不到项目?'}</button><button type="button" class="structured-refresh-projects" data-action="refreshProjects">↻ 更新项目</button><span class="project-refresh-status" data-role="project-refresh-status" aria-live="polite"></span></div>
        ${temporary ? `<label class="structured-temp-name">请先点击更新项目，若还是没有，请准确填写未同步的项目名称。项目同步后会自动关联上。<input type="text" maxlength="120" value="${escapeHtml(entry.projectName)}" data-action="temporaryName" placeholder="填写准确的项目名称"><span>待同步</span></label>` : ''}
      </section>
      ${taskControls}
      <section class="structured-detail-section">
        <div class="structured-detail-head"><div><b>${entry.taskType==='拍摄'?'拍摄明细':'视频明细'}</b></div>
          ${unified?'':`<div class="structured-quantity"><button type="button" data-action="minus">−</button><strong>${entry.items.length}</strong><button type="button" data-action="plus">＋</button></div>`}
        </div>
        ${!fullForm(entry) ? '' : '<button type="button" class="structured-difficulty-link" data-action="guide">如何判定视频难度升级？</button>'}
        <div class="structured-items${unified?' unified-task-items':''}">${unified&&!entry.taskType?'<p class="work-empty">先选制作类型，展开对应的明细。</p>':entry.items.map((item, index) => renderItem(item, index, Boolean(options.canAdminOverride))).join('')}</div>
        ${unified?'':'<button type="button" class="structured-add-next" data-action="plus">＋ 新增制作项</button>'}
      </section>`;
    let notice=modal.querySelector('.schedule-title-notice');if(!notice){notice=document.createElement('p');notice.className='schedule-title-notice';modal.querySelector('.structured-modal-head').insertBefore(notice,modal.querySelector('.structured-modal-head > button'));}notice.textContent='请按实际任务填写，取消请及时删除排班，转交请移动到实际执行老师，最终分数会由人工复核。';const difficultyLink=modal.querySelector('.structured-difficulty-link');if(difficultyLink)modal.querySelector('.structured-detail-head').appendChild(difficultyLink);
    
    if(unified&&fullForm(entry)) {
      const projectField=modal.querySelector('.structured-project-field');
      const controls=modal.querySelector('.task-order-controls');
      if(projectField&&controls) projectField.insertAdjacentElement('afterend',controls);
    }
    entry.items.forEach((item,index)=>{if(item.productionType==='修改'&&item.referenceLocked)modal.querySelectorAll(`[data-item-index="${index}"] [data-action="productType"],[data-item-index="${index}"] [data-action="ruleId"]`).forEach(el=>el.disabled=true);});
    renderWorkload();
    scrollBody.scrollTop=previousScroll;
    if(unified&&entry.taskType==='剪辑'&&!options.copyMode){
      entry.items.forEach((item,index)=>{
        const saved=options.entry?.items?.some(old=>old.id===item.id);
        if(!item.ratingLocked&&!saved)return;
        const row=modal.querySelector(`[data-item-index="${index}"]`);
        row?.querySelectorAll('[data-action="productType"],[data-action="ruleId"]').forEach(input=>{
          input.disabled=true;
          input.title='请从「编辑视频信息」调整制作内容和基础分';
        });
        const name=row?.querySelector('[data-action="videoName"]');
        if(saved&&name){name.readOnly=true;name.title='请从「编辑视频信息」修改视频';}
      });
      if(options.mode==='edit'){modal.querySelector('[data-action="projectSearch"]')?.setAttribute('disabled','');modal.querySelector('[data-action="missingProject"]')?.setAttribute('disabled','');}
    }
    modal.style.display = 'flex';
    const currentEditor = editorState;
    if (!options.projectsLoaded && !currentEditor.loadingProjects && fullForm(entry)) { currentEditor.loadingProjects=true; fetch('/api/projects').then(response => response.json()).then(result => {
      if (editorState !== currentEditor) return;
      if(currentEditor.refreshingProjects || currentEditor.manuallyRefreshed) return;
      const status = modal.querySelector('[data-role="project-refresh-status"]');
      if (result.projectRefresh?.error && status) status.textContent = result.projects?.length
        ? '项目更新暂时失败，已显示上次的列表。' : '项目列表暂不可用，可稍后重试或填写临时项目。';
      if (!result.ok || !Array.isArray(result.projects) || !result.projects.length) return;
      globalThis.ScheduleProjectCatalog = result.projects;
      globalThis.ScheduleProjectMatches=result.matches||{};
      editorState.options.projects = result.projects;
      editorState.options.projectsLoaded = true;
      const input=modal.querySelector('[data-action="projectSearch"]');
      if(input && document.activeElement===input)renderProjectResults(input.value);
      document.dispatchEvent(new CustomEvent('structured-projects-ready'));
    }).catch(() => {}).finally(()=>{currentEditor.loadingProjects=false;}); }
  }

  function showEditorError(message) {
    const el = document.querySelector('#structuredScheduleModal [data-role="error"]');
    if (el) el.textContent = message || '';
  }

  // Only include complete SKUs in the preview; empty lines have a legacy default
  // difficulty but do not reserve points until a production rule is selected.
  function pointPreview(entry, options, dates) {
    if (!entry || entry.schemaVersion !== 2 || !currentScale(entry.startDate || options.date)) return '';
    const items = entry.items.filter(item => item.productionType === '修改' ? item.expectedHours > 0 : item.ruleId);
    const draft = {...entry, items};
    const total = points.points(draft);
    const before = options.mode === 'edit' ? options.entry : null;
    const incomplete = items.length !== entry.items.length;
    const heading = items.length ? total + ' 分' : '待填写';
    const days = (options.dailyPoints ? dates : []).map(date => {
      const other = Math.round((Number(options.dailyPoints?.[date]) || 0) * 100);
      const was = other + Math.round(points.dailyPoints(before,date,options.date) * 100);
      const now = other + Math.round(points.dailyPoints(draft,date,options.date) * 100);
      const status = now > 1500 ? '超出 ' + ((now - 1500)/100) + ' 分，请与编导确认' : now === 1500 ? '已排满' : '可排 ' + ((1500 - now)/100) + ' 分';
      return `<div class="point-day${now>1500?' over':now===1500?' full':''}"><time>${escapeHtml(date.slice(5))}</time><span>${was/100} → <strong>${now/100} 分</strong></span><small>${status}</small></div>`;
    }).join('');
    return `<section class="point-preview"><div class="draft-total"><b>${incomplete&&items.length?'已填小计':'本单'}</b><strong>${heading}</strong></div>
      <small>${entry.external?'外协仅看排期，不计入制作老师的绩效':'每日占用 · 15 分为满档'}</small>${days}</section>`;
  }

  function renderWorkload(){
    if(!editorState||!globalThis.ScheduleDomain)return;
    const {entry,options}=editorState,domain=globalThis.ScheduleDomain;
    if(!options.date)return;
    let gauge=document.querySelector('#structuredScheduleModal .task-workload');
    if(!gauge){gauge=document.createElement('aside');gauge.className='task-workload';document.querySelector('#structuredScheduleModal .structured-modal-body').prepend(gauge);}
    const usage=domain.allocation(entry,options.date,RULES,options.occupied||{});
    const times=entry.items.map(item=>{const rule=RULES.find(r=>r.id===item.ruleId);return item.productionType==='修改'?(item.expectedHours?item.expectedHours+' 小时（填写值）':'待填写'):rule?.productType==='拍摄'?rule.duration:rule?.hours||'待评估';});
    const days=usage.days.map(day=>{
      const busy=options.existingScheduleDays?.includes(day.date)||day.existing||options.unknownWorkload?.[day.date];
      return `<div class="workload-day${busy?' is-busy':''}"><span>${escapeHtml(day.date.slice(5))}</span><small>${busy?'已有排期，请协调':'暂无其他排期'}</small></div>`;
    });
    gauge.innerHTML=pointPreview(entry,options,usage.days.map(day=>day.date))+
      '<section><b>已有排期</b>'+days.join('')+'</section><section><b>参考制作时间</b>'+
      times.map((value,i)=>`<p>第 ${i+1} 项<strong>${escapeHtml(value)}</strong></p>`).join('')+
      '<small>仅供排期参考，不代表实际工时或制作老师的绩效效率。</small></section>';
  }

  function chooseVideo(index, video, slot = 0) {
    if (!editorState || !editorState.entry.items[index]) return;
    const item = editorState.entry.items[index];
    if(nameUsedElsewhere(index,slot,video.name)){showEditorError(duplicateMessage);return;}
    if (item.productionType === '拍摄') {
      Object.assign(item.shootingVideos[slot], {videoId:video.id,videoName:video.name});
      item.videoName = item.shootingVideos.map(video=>video.videoName).join('、');
      item.videoId = item.shootingVideos[0].videoId;
      const input = document.querySelector(`#structuredScheduleModal [data-action="videoName"][data-index="${index}"][data-slot="${slot}"]`);
      if(input) input.value=video.name;
      document.querySelector(`#structuredScheduleModal [data-video-results="${index}:${slot}"]`)?.classList.remove('is-open');
      renderEditor();
      return;
    }
    item.videoId = video.id; item.videoName = video.name; item.nameConfirmed = true;
    item.ratingLocked=Boolean(video.initialOrderId);
    item.referenceLocked=Boolean(video.ruleId);if (video.ruleId && !item.manualScore) {
      item.productType = video.productType; updateItem(index, 'ruleId', item.productionType==='剪辑'&&!video.initialOrderId?currentRuleId(video.ruleId):video.ruleId);
      renderEditor(); showEditorError(''); return;
    }
    const input = document.querySelector(`#structuredScheduleModal [data-action="videoName"][data-index="${index}"]`);
    if (input) input.value = video.name;
    document.querySelector(`#structuredScheduleModal [data-video-results="${index}:0"]`)?.classList.remove('is-open');
    showEditorError('');
    renderEditor();
  }

  function nameUsedElsewhere(index,slot,name){const domain=globalThis.ScheduleDomain;const key=domain?.titleKey(name);return key&&editorState.entry.items.some((item,i)=>(item.productionType==='拍摄'?(item.shootingVideos||[]):[item]).some((video,s)=>(i!==index||s!==slot)&&domain.titleKey(video.videoName)===key));}

  function videoScope(video, current) {
    const {options} = current;
    const related = options.relatedOrders || [];
    const linked = related.filter(order => order.entry?.items?.some(item => item.videoId === video.id));
    const original = linked.find(order => order.entry.taskType === '剪辑');
    const usePoints = original ? currentScale(original.entry.startDate || original.date) : editorUsesPoints();
    const initial = original?.entry.items.find(item => item.videoId === video.id);
    return {linked, usePoints, initial};
  }

  function catalogRating(rule, scope) {
    if (!rule) return '—';
    const saved = scope.initial?.ruleId === rule.id ? scope.initial.score : null;
    return rule.grade + ' · ' + (saved ?? scoreForRule(rule,scope.usePoints)) + ' 分';
  }

  function linkedOrdersHtml(video, rule, scope) {
    if (!scope.linked.length) return '';
    const rows = scope.linked.map(({entry,personName,date}) => {
      const item = entry.items.find(value => value.videoId===video.id);
      const start = entry.startDate || date || '';
      const span = start + (entry.endDate && entry.endDate!==start ? ' 至 ' + entry.endDate.slice(5) : '');
      let change = '人工复核';
      if (item.productionType==='修改') {
        if (currentScale(start)) change = points.itemPoints(item) + ' 分（按时长）';
      } else if (rule) {
        const after = rule.id===item.ruleId ? item.score : scoreForRule(rule,currentScale(start));
        change = item.score===after ? after+' 分' : item.score+' → '+after+' 分';
      } else change = '待选档位';
      return `<li><span>${escapeHtml(personName)} · ${escapeHtml(item.productionType)}<time>${escapeHtml(span)}</time></span><strong>${escapeHtml(change)}</strong></li>`;
    });
    return `<section class="video-order-impact"><b>关联 ${rows.length} 张排班单</b><small>仅显示该视频的分数</small><ul>${rows.join('')}</ul></section>`;
  }

  function videoDialogHtml(video,remove,index){
    const selected=video.ruleId||editorState?.entry.items[index]?.ruleId||'',rule=RULES.find(r=>r.id===selected),product=rule?.productType||video.productType||'';
    const scope=videoDialogState.scope;
    return `<section class="video-catalog-modal${remove?'':' video-info-modal'}" role="dialog" aria-modal="true" aria-labelledby="videoCatalogTitle"><header class="structured-modal-head"><h3 id="videoCatalogTitle">${remove?'删除视频':'编辑视频信息'}</h3><button type="button" class="btn" data-video-dialog="cancel" aria-label="关闭视频弹窗">✕</button></header><div class="video-catalog-body">${remove?`<p>确定删除《${escapeHtml(video.name)}》？</p><small>已被排班引用的视频不能删除。</small>`:`<p>修改共享视频资料会更新关联排班，不算一次返修。</p><label>视频名称<input maxlength="120" value="${escapeHtml(video.name)}" data-video-dialog="name"></label><div class="video-info-selects"><label>产品类型<select data-video-dialog="productType">${placeholderOption('请选择产品类型',!product)}${optionHtml(PRODUCT_TYPES.filter(p=>p!=='拍摄'),product)}</select></label><label>制作内容<select data-video-dialog="ruleId">${placeholderOption('请选择制作内容',!selected)}${selectableRules(product,selected).map(r=>ruleOptionHtml(r,selected,scope.usePoints)).join('')}</select></label></div><div class="video-info-metrics"><label>难度分级<output data-video-dialog="difficulty">${escapeHtml(rule?.difficulty||'—')}</output></label><label>基础分<output data-video-dialog="score">${escapeHtml(catalogRating(rule,scope))}</output></label><label>参考制作时间<output data-video-dialog="hours">${escapeHtml(rule?.hours||'待评估')}</output></label></div><div data-video-dialog="preview" aria-live="polite">${linkedOrdersHtml(video,rule,scope)}</div><small>飞书已填积分保留；已封账视频不可直接修改。</small>`}<p class="structured-error" data-video-dialog="error" aria-live="polite"></p></div><footer class="structured-modal-foot"><button type="button" class="btn" data-video-dialog="cancel">取消</button><button type="button" class="btn ${remove?'video-danger-confirm':'btn-p'}" data-video-dialog="save">${remove?'确认删除':'保存视频信息'}</button></footer></section>`;
  }
  function updateVideoDialogRule(productChanged=false){
    const modal=document.getElementById('videoCatalogDialog');if(!modal)return;
    const product=modal.querySelector('[data-video-dialog="productType"]').value,select=modal.querySelector('[data-video-dialog="ruleId"]');
    const {current,video,scope}=videoDialogState;
    if(productChanged)select.innerHTML=placeholderOption('请选择制作内容',true)+selectableRules(product).map(r=>ruleOptionHtml(r,'',scope.usePoints)).join('');
    const rule=RULES.find(r=>r.id===select.value);
    for(const [key,value]of Object.entries({difficulty:rule?.difficulty||'—',score:catalogRating(rule,scope),hours:rule?.hours||'待评估'}))modal.querySelector(`[data-video-dialog="${key}"]`).textContent=value;
    const preview=modal.querySelector('[data-video-dialog="preview"]');
    if (!preview) return;
    const {entry,options}=current;
    preview.innerHTML=linkedOrdersHtml(video,rule,scope);
    if (!globalThis.ScheduleDomain || !options.dailyPoints) return;
    if (!rule || rule.id===video.ruleId || !editorUsesPoints() || entry.taskType!=='剪辑' || !entry.items.some(item=>item.videoId===video.id)) return;
    const items=entry.items.map(item=>item.videoId===video.id ? {...item,ruleId:rule.id,score:rule.score} : item);
    const {start,end}=globalThis.ScheduleDomain.range(entry,options.date);
    preview.innerHTML+=pointPreview({...entry,items},options,globalThis.ScheduleDomain.dates(start,end));
  }
  async function editSelectedVideo(index){
    try{const current=editorState,item=current?.entry.items[index];if(!item?.videoId)return;
      const params=new URLSearchParams({projectId:current.entry.projectId,projectName:current.entry.projectName,query:item.videoName});
      const result=await(await fetch('/api/videos?'+params)).json(),video=result.videos?.find(v=>v.id===item.videoId);
      if(!video)throw Error('视频信息已更新，请重新搜索选择');if(editorState===current)openVideoDialog(index,0,video,false);
    }catch(error){showEditorError(error.message);}
  }
  function openVideoDialog(index,slot,video,remove){
    closeVideoDialog();videoDialogState={current:editorState,index,slot,video,remove,scope:videoScope(video,editorState)};
    const overlay=document.createElement('div');overlay.id='videoCatalogDialog';overlay.className='modal-overlay structured-overlay video-catalog-overlay';
    overlay.innerHTML=videoDialogHtml(video,remove,index);
    overlay.addEventListener('click',event=>{const action=event.target.closest('[data-video-dialog]')?.dataset.videoDialog;if(action==='cancel')closeVideoDialog();if(action==='save')submitVideoDialog();});
    overlay.addEventListener('change',event=>{const key=event.target.dataset.videoDialog;if(key==='productType'||key==='ruleId')updateVideoDialogRule(key==='productType');});
    overlay.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();closeVideoDialog();}if(event.key==='Enter'&&event.target.matches('input')){event.preventDefault();submitVideoDialog();}});
    document.body.appendChild(overlay);overlay.style.display='flex';overlay.querySelector('input')?.focus();
  }
  function closeVideoDialog(){document.getElementById('videoCatalogDialog')?.remove();videoDialogState=null;}
  async function submitVideoDialog(){
    const dialog=videoDialogState;if(!dialog||dialog.saving)return;const {current,index,slot,video,remove}=dialog;
    const modal=document.getElementById('videoCatalogDialog'),name=remove?video.name:modal.querySelector('input').value.trim();
    const errorEl=modal.querySelector('[data-video-dialog="error"]'),button=modal.querySelector('[data-video-dialog="save"]');
    dialog.saving=true;button.disabled=true;
    try{
    if(!remove&&!name)throw Error('请填写视频名称');
    if(!remove&&nameUsedElsewhere(index,slot,name))throw Error(duplicateMessage);
    const ruleId=remove?undefined:modal.querySelector('[data-video-dialog="ruleId"]').value;
    if(!remove&&modal.querySelector('[data-video-dialog="productType"]').value&&!ruleId)throw Error('请选择制作内容');
    const response=await fetch('/api/videos/'+encodeURIComponent(video.id)+'/manage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:current.options.actor,remove,name,ruleId,expectedVersion:video.metadataRevision||0})});
    const result=await response.json();if(!result.ok)throw Error(result.error);
    if(editorState!==current)return;
    const id=video.id;
    const rule=RULES.find(r=>r.id===result.video.ruleId);
    if(!remove&&current.entry.items[index]&&!current.entry.items[index].videoId&&current.entry.items[index].videoName===video.name)Object.assign(current.entry.items[index],{videoId:id,videoName:result.video.name});
    for(const detail of current.entry.items)for(const candidate of detail.productionType==='拍摄'?(detail.shootingVideos||[]):[detail])if(candidate.videoId===id){candidate.videoId=remove?'':id;candidate.videoName=remove?'':result.video.name;}
    if(!remove&&rule)for(const detail of current.entry.items)if(detail.videoId===id){
      const changed=detail.ruleId!==rule.id;
      Object.assign(detail,{ruleId:rule.id,productType:rule.productType,difficulty:rule.difficulty,expectedTime:rule.hours||''});
      if(detail.productionType==='剪辑') {
        if (changed) Object.assign(detail,{grade:rule.grade,score:scoreForRule(rule,editorUsesPoints())});
      } else detail.referenceLocked=true;
    }
    for(const detail of current.entry.items)if(detail.productionType==='拍摄'){detail.videoName=detail.shootingVideos.map(v=>v.videoName).join('、');detail.videoId=detail.shootingVideos[0]?.videoId||'';}
    if(result.state){
      const tasks=globalThis.ScheduleDomain?.tasks(result.state);
      const latest=tasks?.get(current.entry.orderId)?.entry;
      if(latest)current.options.entry=JSON.parse(JSON.stringify(latest));
      if(tasks && current.options.relatedOrders)current.options.relatedOrders=[...tasks.values()];
      if(current.options.onVideoUpdated)await current.options.onVideoUpdated(result.state);
      else if(typeof globalThis.loadData==='function')await globalThis.loadData();
    }
    current.videoResults={};closeVideoDialog();renderEditor();showEditorError('');
    }catch(error){if(videoDialogState===dialog)errorEl.textContent=error.message;}finally{dialog.saving=false;button.disabled=false;}
  }

  function queueVideoSearch(index, query, slot = 0) {
    if (!editorState || !fullForm(editorState.entry)) return;
    const current = editorState, item = current.entry.items[index];
    const searchKey = `${index}:${slot}`;
    const projectIdentity=JSON.stringify([current.entry.projectId,current.entry.projectName]);
    if (!current.entry.projectName) {
      const box = document.querySelector(`#structuredScheduleModal [data-video-results="${searchKey}"]`);
      if (box) { box.innerHTML = '<p>可先填写名称，选择项目后再关联已有视频</p>'; box.classList.add('is-open'); }
      return;
    }
    clearTimeout(current.videoTimers[searchKey]);
    const sequence = (current.videoSearchSequence[searchKey] || 0) + 1;
    current.videoSearchSequence[searchKey] = sequence;
    current.videoTimers[searchKey] = setTimeout(async () => {
      try {
        if(editorState!==current || projectIdentity!==JSON.stringify([current.entry.projectId,current.entry.projectName])) return;
        const params = new URLSearchParams({ query, projectId: current.entry.projectId, projectName: current.entry.projectName });
        const result = await (await fetch('/api/videos?' + params)).json();
        if (editorState !== current || current.entry.items[index] !== item || current.videoSearchSequence[searchKey] !== sequence) return;
        if(projectIdentity!==JSON.stringify([current.entry.projectId,current.entry.projectName])) return;
        const box = document.querySelector(`#structuredScheduleModal [data-video-results="${searchKey}"]`);
        if (!box || !box.parentElement.contains(document.activeElement)) return;
        current.videoResults[searchKey] = result.videos || [];
        box.innerHTML = current.videoResults[searchKey].map((video,i) => `<div class="video-candidate-row"><button type="button" class="video-candidate-pick" data-video-index="${i}" data-video-item="${index}" data-slot="${slot}"><span>${escapeHtml(video.name)}</span><small>${video.initialGrade ? '初稿 ' + escapeHtml(video.initialGrade) + ' · ' + escapeHtml(video.initialPoints) + ' 分' : '已有视频'}</small></button><span class="video-candidate-actions"><button type="button" data-video-manage="rename" data-candidate="${i}" data-index="${index}" data-slot="${slot}" aria-label="修改视频 ${escapeHtml(video.name)}">编辑信息</button><button type="button" data-video-manage="delete" data-candidate="${i}" data-index="${index}" data-slot="${slot}" aria-label="删除视频 ${escapeHtml(video.name)}">删除</button></span></div>`).join('') + (cleanText(query) && !current.videoResults[searchKey].some(video => video.name === cleanText(query)) ? `<button type="button" class="video-create-option" data-action="newVideo" data-index="${index}" data-slot="${slot}">＋ 新增《${escapeHtml(query)}》</button>` : !cleanText(query) ? '<p>输入视频名称搜索或新增</p>' : '');
        box.classList.add('is-open');
      } catch (_) { showEditorError('视频目录暂时无法读取，请稍后重试'); }
    }, 180);
  }

  async function createVideo(index, slot = 0) {
    const current = editorState, item = current?.entry.items[index];
    if (!item) return;
    if(nameUsedElsewhere(index,slot,item.productionType==='拍摄'?item.shootingVideos[slot].videoName:item.videoName))throw Error(duplicateMessage);
    const response = await fetch('/api/videos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: item.productionType === '拍摄' ? item.shootingVideos[slot].videoName : item.videoName, projectId: current.entry.projectId, projectName: current.entry.projectName, actor: current.options.actor }) });
    const result = await response.json();
    if (!result.ok) throw new Error(result.error || '新增视频失败');
    if (editorState === current && current.entry.items[index] === item) chooseVideo(index, result.video, slot);
  }

  async function uploadEvidence(input) {
    const current = editorState, index = Number(input.dataset.index), item = current?.entry.items[index];
    if (!item || !input.files?.length) return;
    current.uploads++;
    try {
      for (const file of input.files) {
        if (file.size > 10 * 1024 * 1024) throw new Error('凭证单个文件不能超过10MB');
        const params = new URLSearchParams({ name: file.name, actorId: current.options.actor?.id || '', actorName: current.options.actor?.name || '' });
        const response = await fetch('/api/video-evidence?' + params, { method:'POST', headers:{'Content-Type':'application/octet-stream'}, body:file });
        const result = await response.json();
        if (!result.ok) throw new Error(result.error || '凭证上传失败');
        item.evidence ||= []; item.evidence.push(result.file);
      }
      const list = document.querySelector(`#structuredScheduleModal [data-evidence-list="${index}"]`);
      if (editorState === current && list) list.textContent = item.evidence.map(file => file.name).join('、');
      if (editorState === current) showEditorError('');
    } finally { current.uploads--; input.value = ''; }
  }

  function projectCandidates(projects, query, department, recentIds = []) {
    const unique=new Map();
    for(const project of projects) {
      const key=cleanText(project.name).normalize('NFC');
      const existing=unique.get(key);
      if(!existing) unique.set(key,{...project,aliasIds:[project.id],departments:[...(project.departments||[])]});
      else { existing.aliasIds.push(project.id);existing.departments=[...new Set([...existing.departments,...(project.departments||[])])]; if((project.sourceIndex||0)>(existing.sourceIndex||0)) {existing.id=project.id;existing.sourceIndex=project.sourceIndex;} }
    }
    projects=[...unique.values()];
    const recentRank=project=>Math.min(...project.aliasIds.map(id=>recentIds.indexOf(id)).filter(i=>i>=0),Infinity);
    const keyword = cleanText(query).toLocaleLowerCase();
    const matches = projects.filter(project => project.name.toLocaleLowerCase().includes(keyword));
    const sourceOrder = new Map(projects.map((project, index) => [project.id, project.sourceIndex ?? index]));
    const newest = (a,b) => sourceOrder.get(b.id) - sourceOrder.get(a.id);
    const preferred = new Set(projects.filter(project => recentRank(project)===Infinity && department && (project.departments || []).includes(department)).sort(newest).slice(0,5).map(project => project.id));
    matches.sort((a,b) => {
      const ar=recentRank(a),br=recentRank(b);
      return ((ar!==Infinity||br!==Infinity)?(ar===br?0:ar<br?-1:1):0) || (Number(preferred.has(b.id)) - Number(preferred.has(a.id))) || newest(a,b);
    });
    return matches;
  }

  function renderProjectResults(query = '', visibleCount = 30) {
    if (!editorState || !editorState.entry.contact.userId) return;
    const box = document.querySelector('#structuredScheduleModal [data-role="project-results"]');
    if (!box) return;
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem('schedule-recent-projects-' + (editorState.options.recentKey || '')) || '[]'); } catch (_) {}
    const department = editorState.entry.contact.thirdDepartment || editorState.entry.contact.department;
    const projects = editorState.options.projects || globalThis.ScheduleProjectCatalog || [];
    editorState.projectResults = projectCandidates(projects, query, department, recent);
    editorState.projectQuery = query;
    editorState.projectVisibleCount = visibleCount;
    box.innerHTML = editorState.projectResults.length ? editorState.projectResults.slice(0,visibleCount).map((project,index) => `<button type="button" data-project-index="${index}"><span>${escapeHtml(project.name)}</span><small>${project.aliasIds.some(id=>recent.includes(id)) ? '最近使用' : (project.departments || []).includes(department) ? '本部门' : ''}</small></button>`).join('') + (editorState.projectResults.length > visibleCount ? '<button type="button" data-action="moreProjects">显示更多项目</button>' : '') : '<p>没有找到项目，可点击“找不到项目?”填写临时项目</p>';
    box.classList.add('is-open');
  }

  function renderContactResults(message = '') {
    if (typeof document === 'undefined' || !editorState) return;
    const container = document.querySelector('#structuredScheduleModal [data-role="contact-results"]');
    if (!container) return;
    const people = Array.isArray(editorState.contactResults) ? editorState.contactResults : [];
    if (message) {
      container.innerHTML = `<div class="structured-contact-message">${escapeHtml(message)}</div>`;
      container.classList.add('is-open');
      return;
    }
    if (!people.length) {
      container.innerHTML = '';
      container.classList.remove('is-open');
      return;
    }
    container.innerHTML = people.map((person, index) => `<button type="button" data-contact-index="${index}"><b>${escapeHtml(person.name)}</b><span>${escapeHtml(person.department || '未标注部门')}</span></button>`).join('');
    container.classList.add('is-open');
  }

  async function refreshContactDirectory(button){
    const current=editorState;if(!current||current.refreshingDirectory)return;
    const status=document.querySelector('#structuredScheduleModal [data-role="directory-refresh-status"]');
    current.refreshingDirectory=true;button.disabled=true;if(status)status.textContent='正在更新…';
    try{
      const response=await fetch('/api/dingtalk-directory/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:current.options.actor})}),result=await response.json();
      if(!response.ok||!result.ok)throw Error(result.error||'通讯录更新失败');
      if(editorState!==current)return;
      if(status)status.textContent=result.cached?'10分钟内已更新，使用共享缓存':'通讯录已更新';
      const contact=current.entry.contact;
      if(contact.userId&&typeof current.options.searchContacts==='function'){
        const people=await current.options.searchContacts(contact.name);if(editorState!==current)return;
        const latest=people.find(person=>person.userId===contact.userId);
        if(latest)setContact(latest);else{setContact({name:contact.name,userId:''});if(status)status.textContent='该联系人已不在当前通讯录，请重新选择';}
      }
    }catch(error){if(editorState===current&&status)status.textContent=error.message;}
    finally{current.refreshingDirectory=false;button.disabled=false;}
  }
  async function refreshProjectCatalog(button) {
    const current=editorState;if(!current || current.refreshingProjects) return;
    const status=document.querySelector('#structuredScheduleModal [data-role="project-refresh-status"]');
    current.refreshingProjects=true;button.disabled=true;if(status)status.textContent='正在从飞书更新…';
    try {
      const result=await (await fetch('/api/projects/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:current.options.actor})})).json();
      if(!result.ok || !Array.isArray(result.projects)) throw new Error(result.error||'项目更新失败');
      globalThis.ScheduleProjectCatalog=result.projects;
      globalThis.ScheduleProjectMatches=result.matches||{};
      if(editorState!==current) return;
      current.options.projects=result.projects;current.options.projectsLoaded=true;current.manuallyRefreshed=true;
      if(status){const summary=result.summary||{total:projectCandidates(result.projects,'','').length};status.textContent=result.cached?`已读取最近更新的列表，共 ${summary.total} 个项目（1分钟内共享缓存）`:`已核对 ${summary.total} 个项目；新增 ${summary.added??0}，变更 ${summary.changed??0}，移出 ${summary.removed??0}`;}
      const box=document.querySelector('#structuredScheduleModal [data-role="project-results"]');
      if(box?.classList.contains('is-open')) renderProjectResults(current.projectQuery||'');
    } catch(error) {if(editorState===current && status) status.textContent=error.message;}
    finally {current.refreshingProjects=false;button.disabled=false;}
  }

  function setContact(contact) {
    if (!editorState || !contact) return;
    if (editorState.contactTimer) clearTimeout(editorState.contactTimer);
    editorState.contactSearchSequence += 1;
    editorState.entry.contact = {
      userId: cleanText(contact.userId),
      name: cleanText(contact.name),
      department: cleanText(contact.department),
      departmentPath: cleanText(contact.departmentPath || contact.department),
      thirdDepartment: cleanText(contact.thirdDepartment || contact.department),
    };
    const input = document.querySelector('#structuredScheduleModal [data-action="contact"]');
    const department = document.querySelector('#structuredScheduleModal [data-role="department"]');
    if (input) input.value = editorState.entry.contact.name;
    if (department) department.value = editorState.entry.contact.departmentPath;
    editorState.contactResults = [];
    renderContactResults();
    const projectInput = document.querySelector('#structuredScheduleModal [data-action="projectSearch"]');
    if (projectInput && !(editorState.options.mode==='edit'&&editorState.entry.taskType==='剪辑') && editorState.entry.projectSource !== 'temporary') { projectInput.disabled = false; projectInput.placeholder = '输入项目名称搜索并选择'; }
  }

  function queueContactSearch(value) {
    if (!editorState) return;
    const query = cleanText(value);
    if (editorState.entry.contact.userId && editorState.entry.contact.name === query) {
      renderContactResults();
      return;
    }
    editorState.entry.contact = { userId: '', name: query, department: '' };
    const projectInput = document.querySelector('#structuredScheduleModal [data-action="projectSearch"]');
    if (projectInput) projectInput.disabled = true;
    const department = document.querySelector('#structuredScheduleModal [data-role="department"]');
    if (department) department.value = '';
    if (editorState.contactTimer) clearTimeout(editorState.contactTimer);
    const searchContacts = editorState.options.searchContacts;
    if (typeof searchContacts !== 'function') {
      const contacts = editorState.options.contacts && editorState.options.contacts.length ? editorState.options.contacts : LOCAL_CONTACTS;
      editorState.contactResults = contacts.filter(contact => `${contact.name} ${contact.department}`.includes(query)).slice(0, 20);
      renderContactResults(query && !editorState.contactResults.length ? '没有匹配的人员' : '');
      return;
    }
    if (!query) { editorState.contactResults = []; renderContactResults(); return; }
    renderContactResults('正在搜索“守夜人”钉钉通讯录…');
    const sequence = ++editorState.contactSearchSequence;
    editorState.contactTimer = setTimeout(async () => {
      try {
        const people = await searchContacts(query);
        if (!editorState || sequence !== editorState.contactSearchSequence) return;
        editorState.contactResults = Array.isArray(people) ? people : [];
        renderContactResults(editorState.contactResults.length ? '' : '没有找到在职人员');
      } catch (error) {
        if (!editorState || sequence !== editorState.contactSearchSequence) return;
        editorState.contactResults = [];
        renderContactResults(error && error.message ? error.message : '钉钉通讯录查询失败');
      }
    }, 280);
  }

  function updateItem(index, key, value) {
    if (!editorState || !editorState.entry.items[index]) return;
    const item = editorState.entry.items[index];
    if(key==='productionType' && item.productionType==='拍摄' && value!=='拍摄') {item.videoName=item.shootingVideos[0].videoName;item.videoId=item.shootingVideos[0].videoId;}
    if (['score','expectedHours','actualHours'].includes(key)) item[key] = Math.max(0, Number(value) || 0);
    else if (key === 'manual') {
      item.manualScore = Boolean(value);
      if (!item.manualScore) { const rule = RULES.find(rule => rule.id === item.ruleId); item.grade = rule?.grade || ''; item.score = rule?.score ?? null; }
    } else item[key] = cleanText(value);
    if (key === 'difficulty' && !item.manualScore) Object.assign(item, scoreForDifficulty(item.difficulty));
    if (key === 'videoName') { item.nameConfirmed = true; item.videoId = ''; item.ratingLocked=false;item.referenceLocked=false; }
    if (key === 'ruleId') {
      const rule = RULES.find(rule => rule.id === value);
      if (rule) { item.difficulty = rule.difficulty; item.expectedTime = rule.productType === '拍摄' ? rule.duration : rule.hours; if (!item.manualScore && item.productionType !== '修改') { item.grade = rule.grade; item.score = scoreForRule(rule,editorUsesPoints()); } }
    }
    if (key === 'productType') { item.ruleId = ''; item.grade = ''; item.score = null; }
    if (key === 'productionType' && value === '拍摄') { item.productType = '拍摄'; item.shootingVideos ||= [{videoName:item.videoName,videoId:item.videoId}]; item.ruleId = ''; item.grade = ''; item.score = null; }
    if (key === 'productionType' && value !== '拍摄') { item.productType = ''; item.ruleId = ''; item.grade = ''; item.score = null; }
    if (item.productionType === '修改' && editorUsesPoints()) item.score = revisionScore(item.expectedHours);
  }

  function onFieldChange(target) {
    if (!editorState || !target) return;
    const action = target.dataset.action;
    const index = Number(target.dataset.index);
    const entry = editorState.entry;
    if(action==='taskType') {
      if(!PRODUCTION_TYPES.includes(target.value)||entry.taskType===target.value||editorState.options.mode==='edit')return;
      const previous=entry.taskType;
      entry.taskType=target.value;
      if(previous && previous!=='拍摄' && target.value!=='拍摄'){
        entry.items=entry.items.map(item=>newItem({...item,productionType:target.value,expectedHours:0,referenceLocked:Boolean(item.videoId&&item.ruleId)},editorUsesPoints()));
      } else {
        // A shoot has no named videos. Keep the other draft while switching tabs.
        if(previous)editorState[previous==='拍摄'?'shootDraft':'videoDraft']=entry.items;
        const remembered=target.value==='拍摄'?editorState.shootDraft:editorState.videoDraft;
        entry.items=remembered?.map(item=>item.productionType===target.value?item:newItem({...item,productionType:target.value,expectedHours:0},editorUsesPoints()))||[newItem({productionType:target.value})];
      }
      editorState.linkageError='';
      editorState.linkageToken=null;
      editorState.linkagePending=0;
      renderEditor();
      if(target.value==='修改')loadRevisionReferences();
      return;
    }
    if (action === 'shootCount') { resizeShooting(index, target.value); return; }
    if (action === 'videoName' && entry.items[index]?.productionType === '拍摄') {
      const item=entry.items[index],slot=Number(target.dataset.slot);
      Object.assign(item.shootingVideos[slot],{videoName:target.value,videoId:''});
      item.videoName=item.shootingVideos.map(video=>video.videoName).join('、'); item.videoId=item.shootingVideos[0].videoId; item.nameConfirmed=true;
      if(fullForm(entry)) queueVideoSearch(index,target.value,slot);
      return;
    }
    if (action === 'projectSearch') { if(!editorState.matchingProject){entry.projectId = ''; entry.projectName = '';}renderProjectResults(target.value); return; }
    if (action === 'evidence') { uploadEvidence(target).catch(error => showEditorError(error.message)); return; }
    if (Number.isInteger(index) && index >= 0 && ['productionType', 'videoName', 'productType', 'difficulty', 'grade', 'score', 'ruleId', 'expectedHours', 'actualHours', 'remark'].includes(action)) {
      updateItem(index, action, target.value);
      if (action === 'expectedHours') {
        const output = target.closest('.video-work-item')?.querySelector('[data-revision-score]');
        if (output) output.textContent = revisionLabel(entry.items[index]);
      }
      if (action === 'videoName' && fullForm(entry)) {
        const row=target.closest('.video-work-item');
        row?.querySelector('.video-info-edit')?.remove();
        const product=row?.querySelector('[data-action="productType"]');
        const content=row?.querySelector('[data-action="ruleId"]');
        if(product)product.disabled=false;
        if(content)content.disabled=!entry.items[index].productType;
        queueVideoSearch(index,target.value);
      }
      if (['difficulty', 'grade', 'productType', 'ruleId', 'productionType'].includes(action)) renderEditor();
      return;
    }
    if (action === 'manual' && Number.isInteger(index)) {
      updateItem(index, 'manual', target.checked);
      renderEditor();
    } else if (action === 'project') {
      const projects = editorState.options.projects && editorState.options.projects.length ? editorState.options.projects : (globalThis.ScheduleProjectCatalog || []);
      const project = projects.find(candidate => candidate.id === target.value);
      entry.projectId = project ? project.id : '';
      entry.projectName = project ? project.name.replace('（本地样例）', '') : '';
    } else if (action === 'temporary') {
      entry.projectSource = target.checked ? 'temporary' : 'catalog';
      entry.projectId = '';
      entry.projectName = '';
      renderEditor();
    } else if (action === 'temporaryName') {
      entry.projectName = cleanText(target.value);
    } else if (action === 'contact') {
      queueContactSearch(target.value);
    }
  }

  function addItem() {
    if (!editorState) return;
    editorState.entry.items.push(newItem({productionType:editorState.entry.taskType||''}));
    renderEditor();
  }

  function resizeShooting(index, value) {
    const item=editorState?.entry.items[index];
    if(!item || !Number.isSafeInteger(Number(value)) || Number(value)<1) return;
    const count=Number(value);
    // Guard accidental enormous numeric input; no arbitrary business quantity cap.
    if(count>10000) { showEditorError('条数过大，请检查输入'); return; }
    item.shootingQuantity=count;item.shootingVideos=[];item.videoName='';item.videoId='';
    renderEditor();
  }

  function removeItem(index) {
    if (!editorState || editorState.entry.items.length <= 1) return;
    editorState.entry.items.splice(index, 1);
    renderEditor();
  }

  function validate(entry) {
    const domain=typeof module==='object'&&module.exports?require('./schedule-domain'):globalThis.ScheduleDomain;
    if(domain?.duplicateVideoName(entry))return duplicateMessage;
    if (entry.items.some(item=>!PRODUCTION_TYPES.includes(item.productionType))) return '请先选择每项的制作类型';
    if (fullForm(entry) && !entry.projectName) return '请选择项目，找不到项目时可填写临时项目名称';
    if (fullForm(entry) && !entry.contact.userId) return '请从钉钉通讯录搜索结果中选择对接人';
    if (fullForm(entry) && entry.items.some(item => item.productionType !== '拍摄' && !item.videoId)) return '请输入视频名称后，点击下方“新增”，或点选已有视频';
    if(entry.items.some(item=>item.productionType==='拍摄'&&(!Number.isSafeInteger(item.shootingQuantity)||item.shootingQuantity<1||item.shootingQuantity>10000)))return '请填写有效拍摄条数';
    if (fullForm(entry) && entry.items.some(item => (item.productionType !== '修改'||!item.referenceLocked) && !item.ruleId && !item.manualScore)) return entry.taskType==='修改'?'请补齐新视频的产品类型和初稿制作内容，修改分按预计时间计算':'请选择每条视频的制作内容以确定评分';
    if (fullForm(entry) && entry.items.some(item => item.productionType === '修改' && (!Number.isFinite(item.expectedHours) || item.expectedHours < 0.1))) return '请填写预计修改时间（至少 0.1 小时）';
    const unnamed = entry.items.findIndex(item => item.productionType!=='拍摄'&&!cleanText(item.videoName));
    if (unnamed >= 0) return `请填写第 ${unnamed + 1} 条视频名称`;
    return '';
  }

  async function resolveRevisionReferences(){
    const current=editorState;if(!current||current.entry.taskType!=='修改')return;
    const token=current.linkageToken={};
    current.linkagePending=1;current.linkageError='';
    try{for(let index=0;index<current.entry.items.length;index++){const item=current.entry.items[index],id=item.videoId;if(!id)continue;
      const params=new URLSearchParams({projectId:current.entry.projectId,projectName:current.entry.projectName,query:item.videoName});
      const response=await fetch('/api/videos?'+params),result=await response.json();if(!response.ok||!result.ok)throw Error('视频资料读取失败，请重试');
      if(editorState!==current||current.linkageToken!==token)return;if(current.entry.items[index]!==item||item.videoId!==id)continue;
      const video=result.videos.find(value=>value.id===id);if(!video)throw Error('视频已失效，请重新输入或选择');chooseVideo(index,video);
    }}catch(error){
      if(editorState===current&&current.linkageToken===token){current.linkageError=error.message;showEditorError(error.message);}
    }finally{if(current.linkageToken===token)current.linkagePending=0;}
  }
  function loadRevisionReferences(){if(editorState)editorState.linkagePromise=resolveRevisionReferences();}
  async function saveEditor() {
    const current=editorState;if(!current||current.saving)return;
    if(current.uploads){showEditorError('正在上传，请稍候再保存');return;}
    current.saving=true;
    try{
      if(current.linkagePending)await current.linkagePromise;
      if(editorState!==current)return;
      if(current.linkageError)throw Error(current.linkageError);
      if(fullForm(current.entry)){
        if(!current.entry.projectName||!current.entry.contact.userId){showEditorError('请先选好对接人和项目');return;}
      }
      const entry=normalizeEntry({...current.entry,updatedAt:new Date().toISOString()}),error=validate(entry);if(error){showEditorError(error);return;}
      current.options.validateSave?.(entry);
      const callback=current.options.onSave,recentKey=current.options.recentKey||'';closeEditor(true);if(typeof callback==='function')callback(entry);
      if(fullForm(entry)&&entry.projectId)try{const key='schedule-recent-projects-'+recentKey,ids=JSON.parse(localStorage.getItem(key)||'[]');localStorage.setItem(key,JSON.stringify([entry.projectId,...ids.filter(id=>id!==entry.projectId)].slice(0,8)));}catch(_){}
    }catch(error){if(editorState===current)showEditorError(error.message);}finally{current.saving=false;}
  }

  function openEditor(options = {}) {
    let seed=options.entry||{schemaVersion:2,taskType:'',startDate:options.date,endDate:options.date,contact:options.defaultContact||{}};
    if (options.copyMode && options.date && seed.schemaVersion===2 && seed.startDate!==options.date) {
      const duration = seed.startDate && seed.endDate ? Math.max(0,(Date.parse(seed.endDate)-Date.parse(seed.startDate))/86400000) : 0;
      seed={...seed, startDate:options.date, endDate:globalThis.ScheduleDomain.addDays(options.date,duration)};
    }
    editorState = {
      options:{searchContacts:globalThis.searchDingTalkContacts,...options},
      entry: normalizeEntry({ ...seed, external: Boolean(options.external) },currentScale(seed.startDate||options.date),!options.copyMode&&Boolean(seed.orderId)),
      contactResults: [],
      contactSearchSequence: 0,
      contactTimer: null,
      videoResults: {}, videoSearchSequence: {}, videoTimers: {}, uploads: 0,
    };
    renderEditor();
    showEditorError('');
    if(editorState.entry.taskType==='修改')loadRevisionReferences();
  }

  function closeEditor(silent = false) {
    const callback = editorState && editorState.options && editorState.options.onCancel;
    if (editorState && editorState.contactTimer) clearTimeout(editorState.contactTimer);
    if (editorState) Object.values(editorState.videoTimers || {}).forEach(clearTimeout);
    if (typeof document !== 'undefined') {
      const modal = document.getElementById('structuredScheduleModal');
      if (modal) modal.style.display = 'none';
    }
    editorState = null;
    if (!silent && typeof callback === 'function') callback();
  }

  function openGuide(activeProduct = '全部') {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('difficultyGuideModal');
    if (!modal) return;
    const content = modal.querySelector('[data-role="guide-content"]');
    const tones = { '剪辑':'editing', 'AE动效':'motion', 'AI类':'ai', '拍摄':'shooting' };
    content.innerHTML = `<nav class="guide-product-tabs">${['全部',...PRODUCT_TYPES].map(product => `<button type="button" data-guide-product="${product}" class="${product === activeProduct ? 'active' : ''}">${product}</button>`).join('')}</nav><p class="guide-principle">按实际承担的制作内容判档，不只看时长。营销号初稿每条 5 分，每日 15 分为满档。修改和加班均下修改单，预计 2 小时计 4 分，不重复计初稿分。</p>` + PRODUCT_TYPES.filter(product => activeProduct === '全部' || product === activeProduct).map(product => `<section class="guide-product-section guide-${tones[product]}"><header><h4>${product}</h4><span>${product === '拍摄' ? '半天 10 分 · 全天 15 分，同人同日合并核算' : '选择制作内容，对应基础档位与积分'}</span></header><div class="guide-table-scroll"><table><thead><tr><th>制作内容</th><th>难度 / 等级</th><th>基础分</th><th>预计时间</th><th>判定与升档条件</th><th>参考</th></tr></thead><tbody>${RULES.filter(rule => !rule.retired && rule.productType === product).map(rule => `<tr><td><strong>${escapeHtml(rule.content)}</strong><small>${escapeHtml(rule.duration)}</small></td><td>${escapeHtml(rule.difficulty)}<span class="guide-grade grade-${rule.grade}">${rule.grade}</span></td><td class="guide-score">${rule.score}</td><td>${escapeHtml(product === '拍摄' ? rule.duration : rule.hours || '按项目确认')}</td><td class="guide-criteria">${escapeHtml(rule.standard)}<p><b>升档条件</b> ${escapeHtml(rule.upgrade)}</p></td><td>${rule.links.map((url,index) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">案例${index + 1}</a>`).join('<br>') || '—'}</td></tr>`).join('')}</tbody></table></div></section>`).join('');
    content.onclick = event => { const button = event.target.closest('[data-guide-product]'); if (button) openGuide(button.dataset.guideProduct); };
    modal.style.display = 'flex';
  }

  function closeGuide() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('difficultyGuideModal');
    if (modal) modal.style.display = 'none';
  }

  // Copies reuse the ordinary form. A batch shares one modal and commits atomically at the end.
  function openCopyReview(options = {}) {
    const entries=options.entries||[];if(!entries.length)return;
    copyReviewState={entries,options,index:0,originals:entries.map(entry=>JSON.parse(JSON.stringify(entry)))};
    showCopiedEditor();
  }
  function showCopiedEditor(){
    const state=copyReviewState;if(!state)return;
    const entry=state.entries[state.index],context=state.options.contexts?.[state.index]||{};
    openEditor({...context,entry,mode:'add',copyMode:true,actor:state.options.actor,
      validateSave(saved){
        context.validateCopy?.(saved);
        const prior=JSON.parse(JSON.stringify(entry));Object.keys(entry).forEach(key=>delete entry[key]);Object.assign(entry,saved);
        try{if(state.index===state.entries.length-1)state.options.validate?.();}catch(error){Object.keys(entry).forEach(key=>delete entry[key]);Object.assign(entry,prior);throw error;}
      },
      onSave(saved){
        Object.keys(entry).forEach(key=>delete entry[key]);Object.assign(entry,saved);
        state.index++;if(state.index<state.entries.length){showCopiedEditor();return;}
        const applied=state.options.onConfirm?.();if(applied!==false)copyReviewState=null;
      },
      onCancel(){copyReviewState=null;}
    });
    const title=document.querySelector('#structuredScheduleModal [data-role="title"]');
    if(title)title.textContent=state.entries.length>1?'复制排班单（'+(state.index+1)+'/'+state.entries.length+'）':'复制排班单';
    if(state.options.migration){if(title)title.textContent='补全新版排班信息';const hint=document.createElement('p');hint.style.cssText='padding:10px 14px;background:#fff5df;color:#6b4b20;white-space:pre-wrap';hint.textContent='原排班（供参考）：'+(context.legacyNote||'无')+'\n保存后才会移动；取消保留原排班。';document.querySelector('#structuredScheduleModal [data-role="body"]').prepend(hint);}
  }
  function confirmCopyReview(){saveEditor();}
  function closeCopyReview(){copyReviewState=null;closeEditor(true);}

  function handleClick(event) {
    const manage=event.target.closest?.('[data-video-manage]');
    if(manage&&editorState){event.preventDefault();event.stopPropagation();const index=Number(manage.dataset.index),slot=Number(manage.dataset.slot);const video=editorState.videoResults[`${index}:${slot}`]?.[Number(manage.dataset.candidate)];if(video)openVideoDialog(index,slot,video,manage.dataset.videoManage==='delete');return;}
    const videoTarget = event.target.closest?.('[data-video-index]');
    if (videoTarget && editorState) {
      const index = Number(videoTarget.dataset.videoItem);
      const slot=Number(videoTarget.dataset.slot || 0);
      const video = (editorState.videoResults[`${index}:${slot}`] || [])[Number(videoTarget.dataset.videoIndex)];
      if (video) chooseVideo(index, video, slot);
      return;
    }
    const projectTarget = event.target.closest?.('[data-project-index]');
    if (projectTarget && editorState) {
      const project = editorState.projectResults[Number(projectTarget.dataset.projectIndex)];
      if (!project) return;
      if(editorState.matchingProject){const current=editorState,sourceName=current.entry.projectName;if(!cleanText(sourceName)){showEditorError('请先填写临时项目全名');return;}fetch('/api/projects/match',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:current.options.actor,sourceName,projectId:project.id})}).then(r=>r.json()).then(result=>{if(!result.ok)throw Error(result.error);globalThis.ScheduleProjectMatches=result.matches;if(editorState!==current)return;current.entry.projectId=project.id;current.entry.projectSource='catalog';current.matchingProject=false;renderEditor();}).catch(error=>showEditorError(error.message));return;}
      const sameProject=cleanText(editorState.entry.projectName).normalize('NFC')===cleanText(project.name).normalize('NFC');
      Object.assign(editorState.entry, { projectId: project.id, projectName: project.name, projectSource: 'catalog' });
      if(!sameProject) {
        delete editorState.videoDraft;
        editorState.entry.items.forEach(item => { item.videoId = '';item.ratingLocked=false;item.referenceLocked=false;item.shootingVideos?.forEach(video=>{video.videoId='';}); });
      }
      const input = document.querySelector('#structuredScheduleModal [data-action="projectSearch"]');
      if (input) input.value = project.name;
      document.querySelector('#structuredScheduleModal [data-role="project-results"]').classList.remove('is-open');
      renderEditor();
      return;
    }
    const contactTarget = event && event.target && event.target.closest ? event.target.closest('[data-contact-index]') : null;
    if (contactTarget && editorState) {
      const contact = editorState.contactResults[Number(contactTarget.dataset.contactIndex)];
      if (contact) setContact(contact);
      return;
    }
    const target = event && event.target && event.target.closest ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;
    if(action==='taskType'&&editorState){onFieldChange(target);return;}
    if(action==='editVideoInfo'){event.preventDefault();editSelectedVideo(Number(target.dataset.index));return;}
    if(action==='manualProjectMatch'&&editorState){editorState.matchingProject=true;const input=document.querySelector('#structuredScheduleModal [data-action="projectSearch"]');input.disabled=false;input.placeholder='选择要关联的正式项目';input.value='';input.focus();renderProjectResults('');return;}
    if(['hoursMore','hoursLess'].includes(action)&&editorState){event.preventDefault();const index=Number(target.dataset.index),item=editorState.entry.items[index];updateItem(index,'expectedHours',adjustRevisionHours(item.expectedHours,action==='hoursMore'?.5:-.5));renderEditor();return;}
    if(['taskMore','taskLess'].includes(action)&&editorState){const entry=editorState.entry,delta=action==='taskMore'?1:-1;if(!entry.taskType)return;if(entry.taskType==='拍摄')resizeShooting(0,entry.items[0].shootingQuantity+delta);else if(delta>0)addItem();else removeItem(entry.items.length-1);return;}
    if(action==='voidInitial'&&editorState){
      if(editorState.entry.startDate<globalThis.ScheduleDomain.shanghaiToday()&&!target.dataset.pastConfirmed){
        window.showPastDeletionConfirmation([{id:editorState.entry.orderId}],()=>{target.dataset.pastConfirmed='true';target.click();delete target.dataset.pastConfirmed;});return;
      }
      if(!confirm('作废整张初稿单后，将移除对应排班及飞书中制作老师的绩效记录，并解锁这些视频重新下初稿；操作记录保留。确定作废吗？'))return;
      const current=editorState;target.disabled=true;
      fetch('/api/structured-orders/'+encodeURIComponent(current.entry.orderId)+'/void-initial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:current.options.actor})}).then(response=>response.json()).then(async result=>{if(!result.ok)throw Error(result.error);const callback=current.options.onVoided;closeEditor(true);await callback?.();}).catch(error=>{showEditorError(error.message);target.disabled=false;});return;
    }
    if(action==='refreshDirectory'){event.preventDefault();refreshContactDirectory(target);return;}
    if(action==='refreshProjects') {event.stopImmediatePropagation();refreshProjectCatalog(target);return;}
    if (action === 'moreProjects' && editorState) { event.stopImmediatePropagation(); const box=document.querySelector('#structuredScheduleModal [data-role="project-results"]');const scroll=box.scrollTop; renderProjectResults(editorState.projectQuery, editorState.projectVisibleCount + 30);box.scrollTop=scroll; return; }
    if (['shootMore','shootLess'].includes(action)) { const index=Number(target.dataset.index);resizeShooting(index,editorState.entry.items[index].shootingQuantity+(action==='shootMore'?1:-1));return; }
    if (action === 'newVideo') { createVideo(Number(target.dataset.index),Number(target.dataset.slot||0)).catch(error => showEditorError(error.message)); return; }
    if (action === 'missingProject' && editorState) {
      delete editorState.videoDraft;
      for(const item of editorState.entry.items){item.videoId='';item.referenceLocked=false;item.ratingLocked=false;}
      editorState.entry.projectSource = editorState.entry.projectSource === 'temporary' ? 'catalog' : 'temporary';
      editorState.entry.projectId = ''; editorState.entry.projectName = ''; renderEditor(); return;
    }
    if (action === 'projectSearch') { renderProjectResults(target.value); return; }
    if (action === 'plus') addItem();
    else if (action === 'minus' && editorState && editorState.entry.items.length > 1) removeItem(editorState.entry.items.length - 1);
    else if (action === 'remove') removeItem(Number(target.dataset.index));
    else if (action === 'guide') openGuide();
  }

  function bindDom() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('structuredScheduleModal');
    if (!modal || modal.dataset.bound === '1') return;
    modal.dataset.bound = '1';
    // Do not let a text-selection double click or editing key reach table handlers.
    ['keydown', 'keyup', 'mousedown', 'mouseup', 'dblclick'].forEach(type => {
      modal.addEventListener(type, event => event.stopPropagation());
    });
    modal.addEventListener('keydown',event=>{
      if(event.isComposing || event.keyCode===229 || event.target.tagName!=='INPUT')return;
      const field=event.target.closest('.structured-project-field,.structured-contact-field,.video-name-field');
      const box=field?.querySelector('.is-open');
      if(!box || !['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
      const choices=[...box.querySelectorAll('[data-contact-index],[data-project-index],[data-video-index],[data-action="newVideo"],[data-action="moreProjects"]')];
      if(!choices.length)return;
      event.preventDefault();
      const selected=choices.findIndex(item=>item.hasAttribute('data-highlighted'));
      if(event.key==='Enter'){
        // Never create a video simply because Enter committed some typed text.
        if(selected!==-1)choices[selected].click();
        return;
      }
      choices[selected]?.removeAttribute('data-highlighted');
      const next=event.key==='ArrowDown'?(selected+1)%choices.length:selected<=0?choices.length-1:selected-1;
      choices[next].setAttribute('data-highlighted','');
      choices[next].scrollIntoView({block:'nearest'});
    });
    modal.addEventListener('click', handleClick);
    modal.addEventListener('click',event=>{if(!event.target.readOnly&&event.target.dataset.action==='videoName'&&editorState&&fullForm(editorState.entry))queueVideoSearch(Number(event.target.dataset.index),event.target.value,Number(event.target.dataset.slot||0));});
    modal.addEventListener('focusin', event => { if (event.target.dataset.action === 'projectSearch') renderProjectResults(''); if (!event.target.readOnly && event.target.dataset.action === 'videoName' && editorState && fullForm(editorState.entry)) queueVideoSearch(Number(event.target.dataset.index), event.target.value, Number(event.target.dataset.slot||0)); });
    modal.addEventListener('click', event => { if (!event.target.closest('.structured-project-field')) modal.querySelector('[data-role="project-results"]')?.classList.remove('is-open'); });
    // A project name is a query, not a selection. Handling the blur/change
    // event again can erase a choice while replacing the old form DOM.
    modal.addEventListener('input', event => {
      const target=event.target;
      if(target.tagName==='SELECT'||target.dataset.action==='shootCount')return;
      onFieldChange(target);
      if(target.dataset.action==='expectedHours')renderWorkload();
    });
    modal.addEventListener('change', event => {
      const target=event.target;
      if(target.tagName==='SELECT'||target.dataset.action==='shootCount')onFieldChange(target);
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindDom);
    else bindDom();
  }

  return {
    KIND,
    adjustRevisionHours,
    PRODUCTION_TYPES,
    PRODUCT_TYPES,
    DIFFICULTIES,
    SCORE_MAP,
    LOCAL_PROJECTS,
    LOCAL_CONTACTS,
    DIFFICULTY_REFERENCE,
    isStructured,
    normalizeEntry,
    cloneForCopy,
    scoreForDifficulty,
    summary,
    projectNameFor,
    projectColor,
    configureProjectColors,
    compactCardHtml,
    ruleOptionHtml,
    projectCandidates,
    RULES,
    selectableRules,
    openEditor,
    getDraft: () => editorState ? JSON.parse(JSON.stringify(editorState.entry)) : null,
    closeEditor,
    saveEditor,
    openGuide,
    closeGuide,
    openCopyReview,
    closeCopyReview,
    confirmCopyReview,
  };
});
