const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const multer = require('multer');
const fs = require('fs');
const db = require('./database');
const bot = require('./bot');

// ── Credenciais fixas ─────────────────────────────────────────────
const USUARIO = 'admin';
const SENHA   = 'suporte123';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(cors());
app.use(express.json());

// ── Login ─────────────────────────────────────────────────────────
app.post('/api/login', (req, res) => {
  const { usuario, senha } = req.body;
  if (usuario === USUARIO && senha === SENHA) {
    res.json({ ok: true });
  } else {
    res.status(401).json({ erro: 'Usuário ou senha incorretos' });
  }
});

// ── Middleware de autenticação ────────────────────────────────────
function autenticar(req, res, next) {
  const token = req.headers['x-auth-token'];
  if (token === Buffer.from(`${USUARIO}:${SENHA}`).toString('base64')) {
    return next();
  }
  res.status(401).json({ erro: 'Não autorizado' });
}

// Servir login.html sem autenticação
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ── Upload de imagens ─────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: path.join(__dirname, 'uploads'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `problema_${Date.now()}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext));
  }
});

// Passar io para o bot (atualizações em tempo real)
bot.setIO(io);

// Proteger todas as rotas /api/* exceto /api/login
app.use('/api', (req, res, next) => {
  if (req.path === '/login') return next();
  autenticar(req, res, next);
});

// Servir painel principal (protegido pelo próprio JS)
app.get('/painel', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── API: Problemas ────────────────────────────────────────────────
app.get('/api/problemas', (req, res) => {
  res.json(db.listarTodos());
});

app.post('/api/problemas', (req, res) => {
  const { titulo, resposta } = req.body;
  if (!titulo?.trim() || !resposta?.trim()) {
    return res.status(400).json({ erro: 'Título e resposta são obrigatórios' });
  }
  const result = db.criarProblema(titulo.trim(), resposta.trim());
  res.json(result);
});

app.put('/api/problemas/:id', (req, res) => {
  const { titulo, resposta, ativo } = req.body;
  const { id } = req.params;
  if (!titulo?.trim() || !resposta?.trim()) {
    return res.status(400).json({ erro: 'Título e resposta são obrigatórios' });
  }
  db.editarProblema(id, titulo.trim(), resposta.trim(), ativo ?? 1);
  res.json({ ok: true });
});

app.delete('/api/problemas/:id', (req, res) => {
  const problema = db.buscarProblema(req.params.id);
  // Remover imagem do disco se existir
  if (problema?.imagem) {
    const imgPath = path.join(__dirname, 'uploads', problema.imagem);
    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
  }
  db.excluirProblema(req.params.id);
  res.json({ ok: true });
});

// Upload de imagem para um problema
app.post('/api/problemas/:id/imagem', upload.single('imagem'), (req, res) => {
  if (!req.file) return res.status(400).json({ erro: 'Nenhuma imagem enviada' });

  const problema = db.buscarProblema(req.params.id);
  if (!problema) return res.status(404).json({ erro: 'Problema não encontrado' });

  // Remover imagem antiga se existir
  if (problema.imagem) {
    const antigaPath = path.join(__dirname, 'uploads', problema.imagem);
    if (fs.existsSync(antigaPath)) fs.unlinkSync(antigaPath);
  }

  db.salvarImagem(req.params.id, req.file.filename);
  res.json({ imagem: req.file.filename, url: `/uploads/${req.file.filename}` });
});

// Remover imagem de um problema
app.delete('/api/problemas/:id/imagem', (req, res) => {
  const problema = db.buscarProblema(req.params.id);
  if (problema?.imagem) {
    const imgPath = path.join(__dirname, 'uploads', problema.imagem);
    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
    db.salvarImagem(req.params.id, null);
  }
  res.json({ ok: true });
});

// ── API: Config ───────────────────────────────────────────────────
app.get('/api/config', (req, res) => {
  res.json(db.todasConfigs());
});

app.put('/api/config', (req, res) => {
  const configs = req.body;
  for (const [chave, valor] of Object.entries(configs)) {
    db.setConfig(chave, valor);
  }
  res.json({ ok: true });
});

// ── API: Grupos ───────────────────────────────────────────────────
app.get('/api/grupos', (req, res) => {
  res.json(db.listarGrupos());
});

app.post('/api/grupos', (req, res) => {
  const { grupo_id, nome } = req.body;
  if (!grupo_id?.trim()) return res.status(400).json({ erro: 'ID do grupo obrigatório' });
  db.adicionarGrupo(grupo_id.trim(), nome?.trim() || '');
  res.json({ ok: true });
});

app.delete('/api/grupos/:grupo_id', (req, res) => {
  db.removerGrupo(decodeURIComponent(req.params.grupo_id));
  res.json({ ok: true });
});

// ── API: Bot ──────────────────────────────────────────────────────
app.get('/api/bot/status', (req, res) => {
  res.json({ status: bot.getStatus() });
});

app.get('/api/bot/qr', async (req, res) => {
  const qr = bot.getQR();
  if (!qr) return res.status(404).json({ erro: 'QR não disponível' });
  const dataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
  res.json({ qr: dataUrl });
});

app.post('/api/bot/desconectar', async (req, res) => {
  await bot.desconectar();
  res.json({ ok: true });
});

// ── Socket.IO ─────────────────────────────────────────────────────
io.on('connection', (socket) => {
  socket.emit('status', { status: bot.getStatus() });
});

// ── Iniciar ───────────────────────────────────────────────────────
const PORTA = 3001;
server.listen(PORTA, () => {
  console.log('\n╔══════════════════════════════════════╗');
  console.log('║   BOT SUPORTE TÉCNICO - WhatsApp     ║');
  console.log('╠══════════════════════════════════════╣');
  console.log(`║  Painel: http://localhost:${PORTA}       ║`);
  console.log('╚══════════════════════════════════════╝\n');
  console.log('🚀 Iniciando conexão com WhatsApp...\n');
  bot.iniciarBot();
});
