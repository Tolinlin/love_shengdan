const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/' || url === '/index.html') {
    fs.readFile(path.join(__dirname, 'index.html'), (err, data) => {
      if (err) { res.writeHead(500); return res.end('500'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
  } else {
    res.writeHead(404); res.end('404');
  }
});

const wss = new WebSocketServer({ server });
const rooms = new Map();

/* 下一个圣诞 0 点（UTC+8）的时间戳 */
function nextChristmas() {
  const now = Date.now();
  const tz = 8 * 3600 * 1000;
  const y = new Date(now + tz).getUTCFullYear();
  let target = Date.UTC(y, 11, 24, 16, 0, 0); // UTC+8 的 12/25 00:00
  if (target <= now) target = Date.UTC(y + 1, 11, 24, 16, 0, 0);
  return target;
}

function getRoom(id) {
  if (!rooms.has(id)) {
    rooms.set(id, {
      clients: new Set(),
      ornaments: [],
      gifts: [],
      nextXmas: nextChristmas(),
    });
  }
  return rooms.get(id);
}

const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const broadcast = (room, obj, except) => {
  const data = JSON.stringify(obj);
  for (const c of room.clients) {
    if (c !== except && c.readyState === 1) c.send(data);
  }
};

wss.on('connection', ws => {
  ws.roomId = null;
  ws.name = '神秘朋友';

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    /* ---------- 加入房间 ---------- */
    if (m.type === 'join') {
      const roomId = String(m.room || 'christmas').slice(0, 24);
      ws.name = String(m.name || '神秘朋友').slice(0, 16);
      ws.roomId = roomId;

      const room = getRoom(roomId);
      room.clients.add(ws);

      // 私密心愿：只下发给本人 / 目标
      const visible = room.ornaments.filter(o =>
        !o.to || o.to === ws.name || o.name === ws.name
      );

      send(ws, {
        type: 'init',
        ornaments: visible,
        gifts: room.gifts,
        online: room.clients.size,
        serverNow: Date.now(),
        nextXmas: room.nextXmas,
      });
      broadcast(room, { type: 'presence', online: room.clients.size });
      return;
    }

    if (!ws.roomId) return;
    const room = getRoom(ws.roomId);

    /* ---------- 挂心愿 ---------- */
    if (m.type === 'ornament') {
      const to = String(m.to || '').slice(0, 16).trim() || null;
      const o = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        name: ws.name,
        text: String(m.text || '圣诞快乐').slice(0, 40),
        s: Math.max(-1.1, Math.min(1.1, Number(m.s) || 0)),
        t: Math.max(0.06, Math.min(1, Number(m.t) || 0.5)),
        color: Math.floor(Math.random() * 5),
        to,
      };
      room.ornaments.push(o);
      if (room.ornaments.length > 400) room.ornaments.shift();

      if (!to) {
        broadcast(room, { type: 'ornament', ornament: o });
      } else {
        for (const c of room.clients) {
          if (c !== ws && c.name === to) send(c, { type: 'ornament', ornament: o });
        }
      }
      return;
    }

    /* ---------- 放烟花 ---------- */
    if (m.type === 'firework') {
      broadcast(room, {
        type: 'firework',
        u: Math.max(0, Math.min(1, Number(m.u) || 0)),
        v: Math.max(0, Math.min(1, Number(m.v) || 0)),
      }, ws);
      return;
    }

    /* ---------- 礼物盒：投递 ---------- */
    if (m.type === 'gift') {
      const text = String(m.text || '').slice(0, 40).trim();
      if (!text) return;
      const g = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        from: ws.name,
        text,
      };
      room.gifts.push(g);
      if (room.gifts.length > 200) room.gifts.shift();
      broadcast(room, { type: 'gift', gift: g });
      return;
    }

    /* ---------- 礼物盒：抽取 ---------- */
    if (m.type === 'openGift') {
      const pool = room.gifts.filter(g => g.from !== ws.name);
      if (!pool.length) {
        send(ws, { type: 'giftOpen', gift: null });
      } else {
        const g = pool[Math.floor(Math.random() * pool.length)];
        send(ws, { type: 'giftOpen', gift: g });
      }
      return;
    }
  });

  ws.on('close', () => {
    if (!ws.roomId) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;
    room.clients.delete(ws);
    broadcast(room, { type: 'presence', online: room.clients.size });
  });

  ws.on('error', () => {});
});

server.listen(PORT, () => {
  console.log(`\n🎄  圣诞树已点亮： http://localhost:${PORT}\n`);
});