const t0=Date.now(),tk=new URLSearchParams(location.search).get('t');
async function load(){prog(1);const r=await fetch('/api/upload/'+encodeURIComponent(tk));prog(0);
 if(!r.ok){$('#app').innerHTML='<section class="card"><h1>Link not found</h1><p class="mut">Ask the company that sent you this link for a new one.</p></section>';return hideSplash(t0);}
 const j=await r.json(),todo=j.docs.filter(d=>d.state!=='valid'),ok=j.docs.length-todo.length,pc=Math.round(100*ok/j.docs.length);
 $('#app').innerHTML=`<div class="brand"><span class="dot"></span>VendorReady</div><br><h1><span class="grad">${esc(j.company)}</span> needs documents from ${esc(j.supplier)}</h1>
 <div class="row"><span class="mut">${ok} of ${j.docs.length} documents valid</span><b>${pc}%</b></div><div class="meter"><i style="width:${pc}%"></i></div>
 ${j.docs.map(d=>`<div class="doc ${d.state}"><span>${esc(d.type)}</span><b class="tag ${d.state}">${d.state}${d.expiry?' · expires '+new Date(d.expiry).toLocaleDateString():''}</b></div>`).join('')}
 <section class="card"><h2>${todo.length?'Upload a document':'All documents are up to date'}</h2><form id="f"><select name="type">${(todo.length?todo:j.docs).map(d=>`<option>${esc(d.type)}</option>`).join('')}</select>
 <label class="mut">Expiry date<input type="date" name="expiry" required></label><input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" required><div class="up" hidden><i></i></div><p class="err" id="e"></p><button id="go">Upload</button></form></section>`;
 $('#f').onsubmit=e=>{e.preventDefault();$('#e').textContent='';const b=$('#go'),up=$('.up'),x=new XMLHttpRequest();b.classList.add('loading');up.hidden=false;
  x.open('POST','/api/upload/'+encodeURIComponent(tk));x.upload.onprogress=p=>{if(p.lengthComputable)$('i',up).style.width=Math.round(100*p.loaded/p.total)+'%';};
  x.onload=()=>{b.classList.remove('loading');if(x.status===200){toast('Document uploaded');load();}else{up.hidden=true;try{$('#e').textContent=JSON.parse(x.responseText).error;}catch{$('#e').textContent='Upload failed';}}};
  x.onerror=()=>{b.classList.remove('loading');$('#e').textContent='Network error. Try again.';};x.send(new FormData(e.target));};
 hideSplash(t0);}
load();
