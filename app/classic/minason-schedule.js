/* Required first-visit school schedule setup for Minason Web. */
(function () {
  "use strict";
  if (window.__mwScheduleSetupLoaded) return;
  window.__mwScheduleSetupLoaded = true;
  var KEY = "mw-school-schedule";
  var DEFAULT = [
    { id: "Period 1", start: [7,22], end: [8,8] },
    { id: "Period 2", start: [8,12], end: [8,59] },
    { id: "Period 3", start: [9,3], end: [9,50] },
    { id: "Period 4", start: [9,54], end: [10,41] },
    { id: "Period 5", start: [10,46], end: [11,29] },
    { id: "Lunch", start: [11,33], end: [12,2] },
    { id: "Period 6", start: [12,8], end: [12,52] },
    { id: "Period 7!", start: [12,56], end: [13,43] }
  ];
  function cloneDefault() { return DEFAULT.map(function (x) { return {id:x.id,start:x.start.slice(),end:x.end.slice()}; }); }
  function valid(list) {
    if (!Array.isArray(list) || list.length < 1 || list.length > 14) return false;
    var previousEnd = -1;
    for (var i=0;i<list.length;i++) {
      var p=list[i];
      if (!p || typeof p.id!=="string" || !p.id.trim() || !Array.isArray(p.start) || !Array.isArray(p.end)) return false;
      var a=Number(p.start[0])*60+Number(p.start[1]), b=Number(p.end[0])*60+Number(p.end[1]);
      if (!Number.isFinite(a)||!Number.isFinite(b)||a<0||b>1440||a>=b||a<previousEnd) return false;
      previousEnd=b;
    }
    return true;
  }
  function load() { try { var v=JSON.parse(localStorage.getItem(KEY)||"null"); return valid(v)?v:null; } catch(e) { return null; } }
  function save(list) {
    if (!valid(list)) return false;
    try { localStorage.setItem(KEY,JSON.stringify(list)); } catch(e) { return false; }
    window.dispatchEvent(new Event("mw-schedule-updated"));
    document.querySelectorAll("iframe").forEach(function(f){try{f.contentWindow.postMessage({type:"mw-schedule",schedule:list},"*")}catch(e){}});
    return true;
  }
  var css = ".mwsch-cover{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;padding:18px;background:rgba(3,6,16,.78);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);color:#f4f7ff;font:500 14px system-ui,sans-serif}.mwsch-card{width:min(620px,100%);max-height:min(88vh,820px);overflow:auto;padding:26px;border-radius:26px;border:1px solid rgba(255,255,255,.18);background:linear-gradient(155deg,#18243c,#0b1020);box-shadow:0 30px 100px rgba(0,0,0,.65)}.mwsch-card h2{margin:0 0 8px;font-size:24px;letter-spacing:-.03em}.mwsch-card p{margin:0 0 18px;color:#aab7d1;line-height:1.5}.mwsch-actions{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0}.mwsch-btn{border:1px solid rgba(255,255,255,.16);border-radius:13px;padding:11px 16px;background:#12b9d1;color:#07111a;font-weight:800;cursor:pointer}.mwsch-btn.alt{background:rgba(255,255,255,.08);color:#fff}.mwsch-grid{display:grid;grid-template-columns:minmax(100px,1.2fr) 1fr 1fr auto;gap:8px;align-items:center}.mwsch-remove{border:0;border-radius:8px;padding:7px 9px;background:rgba(255,69,58,.18);color:#ff928a;font-weight:800;cursor:pointer}.mwsch-grid label{display:block;color:#b9c9e3;font-size:11px;margin-bottom:4px}.mwsch-grid input{width:100%;min-width:0;box-sizing:border-box;border:1px solid rgba(255,255,255,.15);border-radius:10px;padding:9px;background:#090f1e;color:#fff;font:inherit}.mwsch-row{display:contents}.mwsch-error{min-height:18px;color:#ff9b9b;font-size:12px;margin-top:8px}@media(max-width:520px){.mwsch-card{padding:18px}.mwsch-grid{grid-template-columns:minmax(90px,1fr) 1fr 1fr auto}.mwsch-grid .mwsch-name{grid-column:1/-1}}";
  function setup() {
    if (!document.body) { setTimeout(setup,100); return; }
    if (!document.getElementById("mwsch-style")) { var st=document.createElement("style");st.id="mwsch-style";st.textContent=css;document.head.appendChild(st); }
    var stored=load();
    if (stored) { window.dispatchEvent(new Event("mw-schedule-updated")); return; }
    open(false);
  }
  function open(edit) {
    var old=document.querySelector(".mwsch-cover");if(old)old.remove();
    var cover=document.createElement("div");cover.className="mwsch-cover";
    var card=document.createElement("section");card.className="mwsch-card";card.setAttribute("role","dialog");card.setAttribute("aria-modal","true");
    var title=document.createElement("h2");title.textContent=edit?"Edit your school schedule":"Set up your school schedule";card.appendChild(title);
    var intro=document.createElement("p");intro.textContent=edit?"Update the periods shown in your Dynamic Island.":"Choose the default school timetable or enter your own. A schedule is required before continuing.";card.appendChild(intro);
    var actions=document.createElement("div");actions.className="mwsch-actions";card.appendChild(actions);
    var error=document.createElement("div");error.className="mwsch-error";card.appendChild(error);
    function btn(label,fn,alt){var b=document.createElement("button");b.type="button";b.className="mwsch-btn"+(alt?" alt":"");b.textContent=label;b.addEventListener("click",fn);actions.appendChild(b);return b}
    function finish(list){if(!save(list)){error.textContent="Please check that each period ends after it starts and periods do not overlap.";return}cover.remove();}
    btn("Use default schedule",function(){finish(cloneDefault())},false);
    btn("Customize",function(){showEditor(edit?(load()||cloneDefault()):cloneDefault())},true);
    if(edit) btn("Cancel",function(){cover.remove()},true);
    function showEditor(source){
      actions.innerHTML="";
      var grid=document.createElement("div");grid.className="mwsch-grid";
      ["Period / class","Start","End",""].forEach(function(t){var h=document.createElement("div");h.textContent=t;h.style.cssText="font-size:11px;color:#8194b8;padding-bottom:5px";grid.appendChild(h)});
      var rows=[];
      function addRow(p){
        if(rows.length>=14){error.textContent="A schedule can have up to 14 periods.";return}
        var name=document.createElement("input");name.className="mwsch-name";name.type="text";name.maxLength=28;name.value=p.id||("Period "+(rows.length+1));name.setAttribute("aria-label","Period name");
        var start=document.createElement("input");start.type="time";start.value=String(p.start[0]).padStart(2,"0")+":"+String(p.start[1]).padStart(2,"0");start.setAttribute("aria-label","Start time");
        var end=document.createElement("input");end.type="time";end.value=String(p.end[0]).padStart(2,"0")+":"+String(p.end[1]).padStart(2,"0");end.setAttribute("aria-label","End time");
        var remove=document.createElement("button");remove.type="button";remove.className="mwsch-remove";remove.textContent="×";remove.title="Remove period";remove.addEventListener("click",function(){if(rows.length<=1){error.textContent="Keep at least one period.";return}var index=rows.findIndex(function(r){return r.name===name});if(index>=0)rows.splice(index,1);name.remove();start.remove();end.remove();remove.remove()});
        grid.appendChild(name);grid.appendChild(start);grid.appendChild(end);grid.appendChild(remove);rows.push({name:name,start:start,end:end});
      }
      source.forEach(addRow);
      card.insertBefore(grid,error);
      actions.innerHTML="";
      btn("Add period",function(){if(rows.length>=14){error.textContent="A schedule can have up to 14 periods.";return}var last=rows[rows.length-1],base=(last&&last.end.value)||"14:00",parts=base.split(":").map(Number),mins=parts[0]*60+parts[1]+5,sh=Math.min(23,Math.floor(mins/60)),sm=mins%60,eh=Math.min(23,sh+1);addRow({id:"Period "+(rows.length+1),start:[sh,sm],end:[eh,sm]});error.textContent=""},true);
      btn("Save schedule",function(){
        var values=rows.map(function(r){function parse(v){var p=v.split(":");return [+p[0],+p[1]]}return{id:r.name.value.trim(),start:parse(r.start.value),end:parse(r.end.value)}});
        if(values.some(function(x){return !x.id||!x.start.every(Number.isFinite)||!x.end.every(Number.isFinite)})){error.textContent="Fill in every period name and time.";return}
        finish(values);
      },false);
      btn("Back",function(){grid.remove();error.textContent="";open(edit)},true);
    }
    cover.appendChild(card);document.body.appendChild(cover);
    if (!edit) { cover.addEventListener("keydown",function(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation()}}); }
  }
  window.minasonSchedule = { open: function () { open(true); } };
  function ready(){setup()}
  window.addEventListener("mw-initial-ready",ready,{once:true});
  if(window.__mwInitialReady)setup();
})();
