const socket = io();
const $ = id => document.getElementById(id);
let current = { code: null, name: "", role: "", hostId: null, stream: null, peers: new Map(), screen: null, micOn: true, cameraOn: true };
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}
function show(view) {
  ["homeView","createView","joinView","roomView"].forEach(id => $(id).classList.toggle("hidden", id !== view));
  window.scrollTo({top:0, behavior:"smooth"});
}
function refreshRooms() { socket.emit("list-public-rooms"); }
$("openCreate").onclick = $("createTile").onclick = () => show("createView");
$("openJoin").onclick = $("joinTile").onclick = () => show("joinView");
document.querySelectorAll("[data-home]").forEach(b => b.onclick = () => show("homeView"));
$("homeBrand").onclick = e => { e.preventDefault(); if (!current.code) show("homeView"); };
$("refreshRooms").onclick = refreshRooms;

socket.on("connect", refreshRooms);
socket.on("room-info", info => {
  $("roomTitle").textContent = info.title || "Classroom";
  $("roomCode").textContent = info.code || current.code || "------";
  current.hostId = info.hostId || null;
});
socket.on("public-rooms", rooms => {
  const host = $("publicRooms");
  if (!rooms.length) { host.innerHTML = '<div class="empty-state">No public classes are live right now.</div>'; return; }
  host.innerHTML = "";
  rooms.forEach(room => {
    const item = document.createElement("div"); item.className = "public-room";
    const info = document.createElement("div"); const title = document.createElement("b"); title.textContent = room.title;
    const meta = document.createElement("small"); meta.textContent = `${room.host} · ${room.count} online`;
    info.append(title, meta);
    const btn = document.createElement("button"); btn.className = "join-public"; btn.textContent = "Join";
    btn.onclick = () => { $("studentName").value = $("studentName").value || "Guest"; joinRoom(room.code, $("studentName").value, room.code); };
    item.append(info, btn); host.append(item);
  });
});

$("createForm").onsubmit = e => {
  e.preventDefault();
  socket.emit("create-room", { name: $("teacherName").value, title: $("classTitle").value, visibility: $("visibility").value }, async result => {
    if (!result?.ok) return toast(result?.error || "Could not create class.");
    await enterClass(result);
  });
};
$("joinForm").onsubmit = e => {
  e.preventDefault();
  const code = $("classCode").value.trim().toUpperCase();
  joinRoom(code, $("studentName").value, code);
};
function joinRoom(code, name, invite) {
  socket.emit("join-room", { code, name, invite }, async result => {
    if (!result?.ok) return toast(result?.error || "Could not join class.");
    await enterClass(result);
  });
}

async function enterClass(result) {
  current.code = result.code; current.name = result.name; current.role = result.role;
  $("localLabel").textContent = `${current.name} (You)`;
  $("localAvatar").textContent = current.name.charAt(0).toUpperCase();
  $("roomCode").textContent = current.code;
  $("roomTitle").textContent = "Your classroom";
  show("roomView");
  try {
    current.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
    attachLocalVideo(current.stream);
  } catch (err) {
    toast("Camera or microphone unavailable. Check browser permissions.");
    current.stream = new MediaStream();
    $("localPlaceholder").querySelector("small").textContent = "Camera and microphone off";
  }
  // Existing participants receive peer-joined and initiate their own offers.
  // This client creates offers to all current remote peers after the server member list arrives.
}

function attachLocalVideo(stream) {
  $("localPlaceholder").classList.add("hidden");
  let card = document.getElementById("localVideoCard");
  if (!card) {
    card = document.createElement("div"); card.className = "video-card"; card.id = "localVideoCard";
    const video = document.createElement("video"); video.autoplay = true; video.muted = true; video.playsInline = true; video.id = "localVideo";
    const name = document.createElement("div"); name.className = "video-name"; name.textContent = `${current.name} (You)`;
    card.append(video, name); $("videoGrid").prepend(card);
  }
  $("localVideo").srcObject = stream;
}
function makePeer(id) {
  if (current.peers.has(id)) return current.peers.get(id);
  const pc = new RTCPeerConnection(rtcConfig);
  current.peers.set(id, pc);
  if (current.stream) current.stream.getTracks().forEach(track => pc.addTrack(track, current.stream));
  pc.onicecandidate = e => { if (e.candidate) socket.emit("signal", { to: id, data: { candidate: e.candidate } }); };
  pc.ontrack = e => {
    let card = document.getElementById(`peer-${id}`);
    if (!card) {
      card = document.createElement("div"); card.className = "video-card"; card.id = `peer-${id}`;
      const video = document.createElement("video"); video.autoplay = true; video.playsInline = true; video.id = `video-${id}`;
      const label = document.createElement("div"); label.className = "video-name"; label.id = `label-${id}`; label.textContent = "Participant";
      card.append(video, label); $("videoGrid").append(card);
    }
    $("video-"+id).srcObject = e.streams[0];
  };
  pc.onconnectionstatechange = () => { if (["failed","closed","disconnected"].includes(pc.connectionState)) removePeer(id); };
  return pc;
}
async function offerTo(id) {
  const pc = makePeer(id);
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  socket.emit("signal", { to: id, data: { description: pc.localDescription } });
}
socket.on("peer-joined", async peer => {
  if (current.code && socket.id < peer.id) {
    makePeer(peer.id);
    await offerTo(peer.id);
  }
});
socket.on("signal", async ({ from, data }) => {
  const pc = makePeer(from);
  try {
    if (data.description) {
      await pc.setRemoteDescription(data.description);
      if (data.description.type === "offer") {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("signal", { to: from, data: { description: pc.localDescription } });
      }
    } else if (data.candidate) {
      await pc.addIceCandidate(data.candidate);
    }
  } catch (e) { console.warn("WebRTC signaling issue:", e); }
});
function removePeer(id) {
  const pc = current.peers.get(id); if (pc) pc.close();
  current.peers.delete(id);
  document.getElementById(`peer-${id}`)?.remove();
}
socket.on("peer-left", ({id}) => removePeer(id));
socket.on("members", members => {
  $("peopleCount").textContent = members.length;
  const list = $("peopleList"); list.innerHTML = "";
  members.forEach(member => {
    const row = document.createElement("div"); row.className = "person";
    const avatar = document.createElement("div"); avatar.className = "person-avatar"; avatar.textContent = member.name.charAt(0).toUpperCase();
    const info = document.createElement("div"); const name = document.createElement("b"); name.textContent = member.name;
    const role = document.createElement("small"); role.textContent = member.role === "host" ? "Teacher · Host" : "Student";
    info.append(name, role); row.append(avatar, info);
    if (current.role === "host" && member.id !== socket.id) {
      const kick = document.createElement("button"); kick.className = "remove-person"; kick.textContent = "Remove";
      kick.onclick = () => socket.emit("host-action", { code: current.code, target: member.id, action: "remove" });
      row.append(kick);
    }
    list.append(row);
  });
  // Make offers to current members when joining a room; only one offer per pair is created by newcomer.
  members.filter(m => m.id !== socket.id && socket.id < m.id && !current.peers.has(m.id)).forEach(m => {
    offerTo(m.id);
  });
});
socket.on("chat-message", data => {
  const msg = document.createElement("div"); msg.className = "chat-message";
  const head = document.createElement("b"); head.textContent = data.name;
  const time = document.createElement("time"); time.textContent = new Date(data.time).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
  head.append(time);
  const body = document.createElement("p"); body.textContent = data.message;
  msg.append(head, body); $("chatMessages").append(msg); $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
});
$("chatForm").onsubmit = e => {
  e.preventDefault(); const input = $("chatInput"); const message = input.value.trim();
  if (message) socket.emit("chat-message", { code: current.code, message });
  input.value = "";
};
document.querySelectorAll(".tab").forEach(tab => tab.onclick = () => {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === tab));
  $("peoplePanel").classList.toggle("hidden", tab.dataset.tab !== "people");
  $("chatPanel").classList.toggle("hidden", tab.dataset.tab !== "chat");
});
$("micBtn").onclick = () => {
  current.micOn = !current.micOn;
  current.stream?.getAudioTracks().forEach(t => t.enabled = current.micOn);
  $("micBtn").classList.toggle("active", current.micOn);
  $("micBtn").querySelector("small").textContent = current.micOn ? "Mute" : "Unmute";
};
$("cameraBtn").onclick = () => {
  current.cameraOn = !current.cameraOn;
  current.stream?.getVideoTracks().forEach(t => t.enabled = current.cameraOn);
  $("cameraBtn").classList.toggle("active", current.cameraOn);
  $("cameraBtn").querySelector("small").textContent = current.cameraOn ? "Camera" : "Start camera";
};
$("screenBtn").onclick = async () => {
  try {
    if (current.screen) {
      current.screen.getTracks().forEach(t => t.stop()); current.screen = null;
      toast("Screen sharing stopped."); return;
    }
    current.screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const track = current.screen.getVideoTracks()[0];
    current.peers.forEach(pc => {
      const sender = pc.getSenders().find(s => s.track?.kind === "video");
      if (sender) sender.replaceTrack(track);
    });
    const localTrack = current.stream?.getVideoTracks()[0];
    if (localTrack && $("localVideo")) $("localVideo").srcObject = new MediaStream([track, ...(current.stream?.getAudioTracks() || [])]);
    track.onended = () => stopScreenShare();
    $("screenBtn").classList.add("active"); $("screenBtn").querySelector("small").textContent = "Stop sharing";
  } catch (e) { toast("Screen sharing was cancelled or unavailable."); }
};
function stopScreenShare() {
  if (!current.screen) return;
  current.screen.getTracks().forEach(t => t.stop()); current.screen = null;
  const track = current.stream?.getVideoTracks()[0];
  current.peers.forEach(pc => {
    const sender = pc.getSenders().find(s => s.track?.kind === "video");
    if (sender && track) sender.replaceTrack(track);
  });
  if ($("localVideo") && current.stream) $("localVideo").srcObject = current.stream;
  $("screenBtn").classList.remove("active"); $("screenBtn").querySelector("small").textContent = "Share screen";
}
$("copyCode").onclick = async () => {
  try { await navigator.clipboard.writeText(current.code); toast("Class code copied."); }
  catch { toast("Your class code is " + current.code); }
};
$("leaveBtn").onclick = $("leaveCallBtn").onclick = () => leaveClass();
function leaveClass() {
  if (!current.code) return;
  socket.emit("leave-room");
  cleanup();
  show("homeView"); refreshRooms();
}
function cleanup() {
  current.peers.forEach(pc => pc.close()); current.peers.clear();
  current.stream?.getTracks().forEach(t => t.stop()); current.screen?.getTracks().forEach(t => t.stop());
  current = { code:null, name:"", role:"", hostId:null, stream:null, peers:new Map(), screen:null, micOn:true, cameraOn:true };
  $("videoGrid").innerHTML = '<div class="video-placeholder" id="localPlaceholder"><div class="avatar-large" id="localAvatar">Y</div><b id="localLabel">You</b><small>Connecting camera…</small></div>';
  $("chatMessages").innerHTML = "";
}
socket.on("removed-from-class", () => { cleanup(); show("homeView"); toast("You were removed from the class."); });
socket.on("class-closed", () => { cleanup(); show("homeView"); toast("The teacher ended the class."); });
window.addEventListener("beforeunload", () => { if (current.code) socket.emit("leave-room"); });
refreshRooms();
