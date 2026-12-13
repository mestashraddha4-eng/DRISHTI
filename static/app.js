const $ = id => document.getElementById(id);
let token = localStorage.getItem("drishti_token") || "";
let username = localStorage.getItem("drishti_user") || "";
let currentPage = "dashboard", selectedServer = null, chartData = [], monitorTimer = null;

async function api(path, options={}) {
  const headers = {...(options.headers||{}), "Content-Type":"application/json"};
  if(token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch("/api"+path, {...options, headers});
  if(res.status===401){logout(); throw new Error("Please log in again.");}
  const data = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.detail || "Request failed");
  return data;
}
function showAuth(){ $("auth").classList.remove("hidden"); $("app").classList.add("hidden"); }
function showApp(){ $("auth").classList.add("hidden"); $("app").classList.remove("hidden"); $("userPill").textContent=username; navigate("dashboard"); }
function logout(){token="";username="";localStorage.removeItem("drishti_token");localStorage.removeItem("drishti_user");showAuth();}
$("loginBtn").onclick=async()=>{try{
 const body=new URLSearchParams({username:$("username").value,password:$("password").value});
 const r=await fetch("/api/login",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
 const d=await r.json();if(!r.ok)throw Error(d.detail||"Login failed");
 token=d.access_token;username=d.username;localStorage.setItem("drishti_token",token);localStorage.setItem("drishti_user",username);showApp();
}catch(e){$("authMsg").textContent=e.message;}};
$("registerBtn").onclick=async()=>{try{await api("/register",{method:"POST",body:JSON.stringify({username:$("username").value,password:$("password").value})});$("authMsg").textContent="Account created. Now log in."; }catch(e){$("authMsg").textContent=e.message;}};
$("logoutBtn").onclick=logout;
document.querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>navigate(b.dataset.page));
function navigate(page){if(monitorTimer){clearInterval(monitorTimer);monitorTimer=null;}currentPage=page;document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===page));$("pageTitle").textContent=({insights:"AI Insights",privacy:"Privacy & Security"}[page]||page[0].toUpperCase()+page.slice(1));render();}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function badge(h) {
  let c = "";

  if (h === "Poor" || h === "Critical") {
    c = "critical";
  } 
  else if (h === "Fair" || h === "Warning") {
    c = "warning";
  }
  else if (h === "Good") {
    c = "success";
  }

  return `<span class="badge ${c}">${esc(h)}</span>`;
}
async function render(){const c=$("content");c.innerHTML='<div class="empty">Loading…</div>';try{
 if(currentPage==="dashboard") await dashboard(c);
 if(currentPage==="servers") await servers(c);
 if(currentPage==="monitoring") await monitoring(c);
 if(currentPage==="alerts") await alerts(c);
 if(currentPage==="insights") await insights(c);
 if(currentPage==="privacy") await privacy(c);
 if(currentPage==="reports") await reports(c);
 }catch(e){c.innerHTML=`<div class="notice">${esc(e.message)}</div>`;}}
async function getServers(){return api("/servers");}
async function dashboard(c){const ss=await getServers(), aa=await api("/alerts"), open=aa.filter(a=>!a.resolved), poor=ss.filter(s=>s.health==="Poor").length;
 c.innerHTML=`<div class="grid">
 <div class="card"><div class="stat-label">Registered servers</div><div class="stat">${ss.length}</div><div class="sub">Monitored endpoints</div></div>
 <div class="card"><div class="stat-label">Healthy servers</div><div class="stat">${ss.filter(s=>s.health==="Good").length}</div><div class="sub">Latest known status</div></div>
 <div class="card"><div class="stat-label">Open alerts</div><div class="stat">${open.length}</div><div class="sub">Need attention</div></div>
 <div class="card"><div class="stat-label">Critical health</div><div class="stat">${poor}</div><div class="sub">Servers in poor state</div></div></div>
 <div class="two"><div class="card"><h3 class="section-title">Server health overview</h3>${ss.length?ss.map(s=>`<div class="bar-row"><span>${esc(s.name)}</span><div class="bar"><i style="width:${Math.max(2,s.cpu)}%"></i></div><b>${s.cpu.toFixed(0)}%</b></div>`).join(""):'<div class="empty">Add a server to start monitoring.</div>'}</div>
 <div class="card"><h3 class="section-title">Latest alerts</h3>${open.slice(0,5).map(a=>`<div class="alert-item">${badge(a.severity)} <b>${esc(a.server)}</b><p class="small">${esc(a.message)}</p></div>`).join("")||'<div class="empty">No open alerts.</div>'}</div></div>
 <div class="notice">DRISHTI collects operational metrics only. Add a server, then run the local collector to populate this dashboard.</div>`;}
async function servers(c) {
    const ss = await getServers();

    c.innerHTML = `
    <div class="card">
        <h3 class="section-title">Register a monitored server</h3>

        <form id="serverForm" class="form-row">
            <label>Display name
                <input name="name" required placeholder="Production server">
            </label>

            <label>Hostname
                <input name="hostname" required placeholder="server-01.local">
            </label>

            <button>Add server</button>
        </form>

        <p id="formMsg" class="small"></p>
    </div>

    <div class="card">
        <h3 class="section-title">Your servers</h3>

        <div class="table-wrap">
            <table>
                <thead>
                    <tr>
                        <th>Name</th>
                        <th>Hostname</th>
                        <th>Health</th>
                        <th>CPU</th>
                        <th>Memory</th>
                        <th>Disk</th>
                        <th>Server ID</th>
                        <th>Action</th>
                    </tr>
                </thead>

                <tbody>
                    ${ss.map(s => `
                        <tr>
                            <td>${esc(s.name)}</td>
                            <td>${esc(s.hostname)}</td>
                            <td>${badge(s.health)}</td>
                            <td>${s.cpu.toFixed(1)}%</td>
                            <td>${s.memory.toFixed(1)}%</td>
                            <td>${s.disk.toFixed(1)}%</td>
                            <td>${s.id}</td>
                            <td>
                                <button class="danger-btn"
                                    data-delete="${s.id}">
                                    Delete
                                </button>
                            </td>
                        </tr>
                    `).join("") || `
                        <tr>
                            <td colspan="8">No servers added yet.</td>
                        </tr>
                    `}
                </tbody>
            </table>
        </div>
    </div>
    `;

    $("serverForm").onsubmit = async e => {
        e.preventDefault();

        const f = new FormData(e.target);

        try {
            await api("/servers", {
                method: "POST",
                body: JSON.stringify(Object.fromEntries(f))
            });

            render();
        } catch (err) {
            $("formMsg").textContent = err.message;
        }
    };

    document.querySelectorAll("[data-delete]").forEach(button => {
        button.onclick = async () => {
            const id = Number(button.dataset.delete);
            if (!Number.isInteger(id) || id <= 0) return;
            if (!confirm("Delete this server and all its metrics, alerts and insights?")) return;

            button.disabled = true;
            button.textContent = "Deleting...";
            try {
                await api(`/servers/${id}`, { method: "DELETE" });
                if (selectedServer === id) selectedServer = null;
                await render();
            } catch (err) {
                alert("Delete failed: " + err.message);
                button.disabled = false;
                button.textContent = "Delete";
            }
        };
    });
}
async function monitoring(c){
 const ss=await getServers();
 if(!selectedServer&&ss.length)selectedServer=ss[0].id;
 c.innerHTML=`<div class="card live-toolbar"><div><h3 class="section-title">Live device performance</h3><p class="small">Real readings from the selected machine · rolling 60-second window</p></div><div class="live-controls"><label>Device<select id="serverSelect">${ss.map(s=>`<option value="${s.id}" ${s.id===selectedServer?"selected":""}>${esc(s.name)} · ${esc(s.hostname)}</option>`).join("")}</select></label><span id="liveStatus" class="live-status stale"><i></i> Waiting for data</span></div></div>
 ${ss.length?`<div class="live-stats">
 <div class="card live-stat"><div class="stat-label">CPU utilization</div><div class="live-value" id="liveCpu">—<small>%</small></div><div class="meter"><i id="meterCpu"></i></div><div class="small">Processor load</div></div>
 <div class="card live-stat"><div class="stat-label">Memory usage</div><div class="live-value" id="liveMemory">—<small>%</small></div><div class="meter blue"><i id="meterMemory"></i></div><div class="small">RAM utilization</div></div>
 <div class="card live-stat"><div class="stat-label">Disk capacity used</div><div class="live-value" id="liveDisk">—<small>%</small></div><div class="meter yellow"><i id="meterDisk"></i></div><div class="small">System drive</div></div>
 <div class="card live-stat"><div class="stat-label">System health</div><div class="live-value health-value" id="liveHealth">—</div><div class="small" id="lastUpdated">Waiting for first sample</div></div>
 </div>
 <div class="chart-grid">
 <div class="card chart-card"><div class="chart-heading"><div><h3>CPU usage</h3><span>Percentage · last 60 seconds</span></div><b id="cpuNow">—</b></div><canvas id="cpuChart" class="live-chart"></canvas></div>
 <div class="card chart-card"><div class="chart-heading"><div><h3>Memory usage</h3><span>Percentage · last 60 seconds</span></div><b id="memoryNow">—</b></div><canvas id="memoryChart" class="live-chart"></canvas></div>
 <div class="card chart-card"><div class="chart-heading"><div><h3>Disk space used</h3><span>Percentage · last 60 seconds</span></div><b id="diskNow">—</b></div><canvas id="diskChart" class="live-chart"></canvas></div>
 <div class="card chart-card"><div class="chart-heading"><div><h3>Network throughput</h3><span>Download / upload · KB/s</span></div><b id="networkNow">—</b></div><canvas id="networkChart" class="live-chart"></canvas><div class="chart-legend"><span class="legend-download">● Download</span><span class="legend-upload">● Upload</span></div></div>
 <div class="card chart-card"><div class="chart-heading"><div><h3>Disk activity</h3><span>Read / write · KB/s</span></div><b id="diskIoNow">—</b></div><canvas id="diskIoChart" class="live-chart"></canvas><div class="chart-legend"><span class="legend-download">● Read</span><span class="legend-upload">● Write</span></div></div>
 </div>
 <div class="notice live-note">Live values are sampled by the local collector. CPU, RAM and network can fluctuate each second. Disk capacity usually changes slowly; disk activity shows read/write throughput. If the status becomes STALE, check that the collector is running.</div>`:'<div class="empty">Add a device under Servers, then start its collector to see live readings.</div>'}`;
 if(ss.length){
  $("serverSelect").onchange=()=>{selectedServer=Number($("serverSelect").value);loadChart();};
  await loadChart();
  monitorTimer=setInterval(()=>{if(currentPage==="monitoring")loadChart().catch(e=>console.warn("Live refresh failed",e));},1000);
 }
}

async function loadChart(){
 if(!selectedServer)return;
 const rows=await api(`/servers/${selectedServer}/metrics?limit=60`);
 chartData=rows.slice(-60);
 const latest=chartData[chartData.length-1];
 if(!latest){$("liveStatus").className="live-status stale";$("liveStatus").innerHTML="<i></i> Waiting for collector";return;}
 const stamp=new Date(latest.recorded_at.endsWith("Z")?latest.recorded_at:latest.recorded_at+"Z");
 const age=(Date.now()-stamp.getTime())/1000;
 const isLive=age<4;
 $("liveStatus").className=`live-status ${isLive?"live":"stale"}`;
 $("liveStatus").innerHTML=`<i></i> ${isLive?"LIVE":"STALE"}`;
 const setValue=(id,value)=>{const el=$(id);if(el)el.innerHTML=`${Number(value||0).toFixed(1)}<small>%</small>`;};
 setValue("liveCpu",latest.cpu);setValue("liveMemory",latest.memory);setValue("liveDisk",latest.disk);
 $("liveHealth").textContent=latest.health||"Unknown";
 $("liveHealth").className=`live-value health-value ${(latest.health||"").toLowerCase()}`;
 $("lastUpdated").textContent=`Last sample ${Math.max(0,age).toFixed(1)}s ago`;
 [["meterCpu",latest.cpu],["meterMemory",latest.memory],["meterDisk",latest.disk]].forEach(([id,v])=>{const el=$(id);if(el)el.style.width=`${Math.max(0,Math.min(100,v))}%`;});
 $("cpuNow").textContent=`${Number(latest.cpu).toFixed(1)}%`;
 $("memoryNow").textContent=`${Number(latest.memory).toFixed(1)}%`;
 $("diskNow").textContent=`${Number(latest.disk).toFixed(1)}%`;
 $("networkNow").textContent=`↓ ${Number(latest.network_in||0).toFixed(1)} / ↑ ${Number(latest.network_out||0).toFixed(1)} KB/s`;
 $("diskIoNow").textContent=`R ${Number(latest.disk_read||0).toFixed(1)} / W ${Number(latest.disk_write||0).toFixed(1)} KB/s`;
 drawLiveChart("cpuChart",[{key:"cpu",color:"#38d6c3",label:"CPU"}],100);
 drawLiveChart("memoryChart",[{key:"memory",color:"#6ca9ff",label:"RAM"}],100);
 drawLiveChart("diskChart",[{key:"disk",color:"#ffd36e",label:"Disk"}],100);
 drawLiveChart("networkChart",[{key:"network_in",color:"#38d6c3"},{key:"network_out",color:"#6ca9ff"}]);
 drawLiveChart("diskIoChart",[{key:"disk_read",color:"#38d6c3"},{key:"disk_write",color:"#6ca9ff"}]);
}

function drawLiveChart(id,series,fixedMax=null){
 const cv=$(id);if(!cv)return;
 const rect=cv.getBoundingClientRect();if(!rect.width)return;
 const ratio=window.devicePixelRatio||1,w=Math.floor(rect.width*ratio),h=Math.floor(190*ratio);
 if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}
 const ctx=cv.getContext("2d");ctx.clearRect(0,0,w,h);
 const left=42*ratio,right=12*ratio,top=12*ratio,bottom=25*ratio,plotW=w-left-right,plotH=h-top-bottom;
 const all=series.flatMap(s=>chartData.map(d=>Number(d[s.key]||0)));
 let max=fixedMax||Math.max(10,...all);if(!fixedMax)max=max*1.15;
 ctx.font=`${10*ratio}px Segoe UI, Arial`;ctx.textAlign="right";ctx.textBaseline="middle";ctx.fillStyle="#8298b2";
 for(let n=0;n<=4;n++){const y=top+plotH*n/4;ctx.strokeStyle="#263c57";ctx.lineWidth=ratio;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-right,y);ctx.stroke();ctx.fillText((max*(1-n/4)).toFixed(max<=10?1:0),left-7*ratio,y);}
 // Time labels for the 60-second rolling window.
 ctx.textAlign="center";ctx.textBaseline="top";
 [0,.25,.5,.75,1].forEach((f,i)=>{const x=left+plotW*f;const label=i===4?"Now":`-${60*(1-f)}s`;ctx.fillText(label,x,h-bottom+7*ratio);});
 series.forEach(s=>{
  if(chartData.length<1)return;
  ctx.strokeStyle=s.color;ctx.lineWidth=2*ratio;ctx.lineJoin="round";ctx.lineCap="round";ctx.beginPath();
  chartData.forEach((d,i)=>{const x=left+plotW*(chartData.length===1?1:i/(Math.max(1,chartData.length-1)));const value=Math.max(0,Number(d[s.key]||0));const y=top+plotH-(Math.min(max,value)/max)*plotH;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();
  const last=chartData[chartData.length-1];const lx=left+plotW;const ly=top+plotH-(Math.min(max,Number(last[s.key]||0))/max)*plotH;ctx.fillStyle=s.color;ctx.beginPath();ctx.arc(lx,ly,3.2*ratio,0,Math.PI*2);ctx.fill();
 });
}
async function alerts(c) {
  const aa = await api("/alerts");

  const open = aa.filter(a => !a.resolved);
  const resolved = aa.filter(a => a.resolved);
  const critical = open.filter(a => a.severity === "Critical");
  const warning = open.filter(a => a.severity === "Warning");

  c.innerHTML = `
    <div class="grid">

      <div class="card">
        <div class="stat-label">Total Alerts</div>
        <div class="stat">${aa.length}</div>
        <div class="sub">All recorded alerts</div>
      </div>

      <div class="card">
        <div class="stat-label">Critical Alerts</div>
        <div class="stat">${critical.length}</div>
        <div class="sub">Require attention</div>
      </div>

      <div class="card">
        <div class="stat-label">Warnings</div>
        <div class="stat">${warning.length}</div>
        <div class="sub">Performance issues</div>
      </div>

      <div class="card">
        <div class="stat-label">Resolved</div>
        <div class="stat">${resolved.length}</div>
        <div class="sub">Successfully resolved</div>
      </div>

    </div>

    <div class="card">
      <h3 class="section-title">Alert Management Center</h3>

      <p class="small">
        Monitor system warnings, critical events and resolved issues.
      </p>

      ${aa.map(a => `
        <div class="alert-item">
          ${badge(a.severity)}

          <b>${esc(a.server)}</b>

          <span class="small">
            ${new Date(a.created_at + "Z").toLocaleString()}
          </span>

          <p>${esc(a.message)}</p>

          ${a.resolved
            ? '<span class="badge success">Resolved</span>'
            : `<button data-resolve="${a.id}">
                 Mark Resolved
               </button>`
          }

        </div>
      `).join("") || `
        <div class="empty">
          No alerts detected. Your system is running smoothly.
        </div>
      `}
    </div>
  `;

  document.querySelectorAll("[data-resolve]").forEach(b => {
    b.onclick = async () => {
      await api(`/alerts/${b.dataset.resolve}/resolve`, {
        method: "POST"
      });
      render();
    };
  });
}
async function insights(c) {

  const ii = await api("/insights");

  c.innerHTML = `

    <div class="grid">

      <div class="card">
        <div class="stat-label">Total AI Insights</div>
        <div class="stat">${ii.length}</div>
        <div class="sub">Generated system insights</div>
      </div>

      <div class="card">
        <div class="stat-label">Analysis Engine</div>
        <div class="stat">Active</div>
        <div class="sub">Rule-based monitoring</div>
      </div>

      <div class="card">
        <div class="stat-label">Monitoring</div>
        <div class="stat">24/7*</div>
        <div class="sub">While collector is running</div>
      </div>

      <div class="card">
        <div class="stat-label">Recommendations</div>
        <div class="stat">${ii.length}</div>
        <div class="sub">Available insights</div>
      </div>

    </div>

    <div class="card">

      <h3 class="section-title">
        <span>✦</span> Explainable AI Intelligence Center
      </h3>

      <div class="notice">
        DRISHTI analyzes CPU, memory and disk usage
        to identify unusual resource utilization
        and provide actionable recommendations.
      </div>

      <p class="small">
        Note: Current prototype uses transparent
        threshold-based analysis, not trained ML.
      </p>

      ${ii.map(x => `

        <div class="insight-item">

          <h3>${esc(x.title)}</h3>

          <span class="small">
            ${esc(x.server)} ·
            ${new Date(x.created_at + "Z").toLocaleString()}
          </span>

          <p>${esc(x.explanation)}</p>

          <div class="notice">
            <b>Recommended Action</b>
            <p>${esc(x.recommendation)}</p>
          </div>

        </div>

      `).join("") || `

        <div class="empty">
          No insights available yet.
          Insights will appear when monitoring detects
          threshold violations.
        </div>

      `}

    </div>
  `;
}
async function privacy(c){const p=await api("/privacy");c.innerHTML=`<div class="card"><h3 class="section-title">Two-tier privacy design</h3><div class="notice">${esc(p.architecture)}</div><h3>Approved fields sent to dashboard</h3><p>${p.sent_fields.map(x=>`<span class="badge">${esc(x)}</span>`).join(" ")}</p><h3>Not collected by this prototype</h3><p>${p.not_collected.map(x=>`<span class="badge warning">${esc(x)}</span>`).join(" ")}</p><h3>Storage</h3><p>${esc(p.storage)}</p><p class="small">Security controls: hashed passwords, signed expiring login tokens, authenticated API requests, per-user server ownership checks, and an allow-list for telemetry fields.</p><p class="small">For production: use HTTPS, a strong environment SECRET_KEY, database backups, key rotation, rate limiting, audit logs, and a reviewed deployment configuration.</p></div>`;}
async function reports(c){const rr=await api("/reports");c.innerHTML=`<div class="card"><h3 class="section-title">Monitoring report</h3><div class="table-wrap"><table><thead><tr><th>Server</th><th>Samples</th><th>Average CPU</th><th>Average memory</th><th>Average disk</th></tr></thead><tbody>${rr.map(x=>`<tr><td>${esc(x.server)}</td><td>${x.samples}</td><td>${x.avg_cpu}%</td><td>${x.avg_memory}%</td><td>${x.avg_disk}%</td></tr>`).join("")||'<tr><td colspan="5">No report data yet.</td></tr>'}</tbody></table></div><button id="exportBtn">Download CSV report</button></div>`;$("exportBtn").onclick=()=>{const rows=[["Server","Samples","Average CPU","Average memory","Average disk"],...rr.map(x=>[x.server,x.samples,x.avg_cpu,x.avg_memory,x.avg_disk])];const csv=rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="drishti-report.csv";a.click();URL.revokeObjectURL(a.href);};}
if(token) api("/me").then(u=>{username=u.username;showApp();}).catch(showAuth);else showAuth();


   