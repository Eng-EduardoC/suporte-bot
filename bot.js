const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const db = require('./database');

// Sessões aguardando seleção (fallback para digitação de número)
const aguardandoSelecao = new Map();
const TIMEOUT_MENU = 5 * 60 * 1000; // 5 minutos

let sock = null;
let statusConexao = 'desconectado';
let qrAtual = null;
let io = null;

function setIO(socketIO) { io = socketIO; }
function getStatus() { return statusConexao; }
function getQR() { return qrAtual; }

function emitirStatus(status, extra = {}) {
  statusConexao = status;
  if (io) io.emit('status', { status, ...extra });
}

async function iniciarBot() {
  const authDir = path.join(__dirname, 'auth_info');
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Suporte Bot', 'Chrome', '1.0.0'],
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 30000
  });

  // ── QR Code ──────────────────────────────────────────────────
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      qrAtual = qr;
      qrcode.generate(qr, { small: true });
      console.log('\n📱 Escaneie o QR Code acima com o WhatsApp\n');
      QRCode.toDataURL(qr, { width: 280, margin: 2 }).then(dataUrl => {
        emitirStatus('aguardando_qr', { qrImagem: dataUrl });
      });
    }

    if (connection === 'open') {
      qrAtual = null;
      console.log('✅ WhatsApp conectado!');
      emitirStatus('conectado');
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const deveReconectar = code !== DisconnectReason.loggedOut;
      console.log('❌ Conexão encerrada. Código:', code);
      emitirStatus('desconectado');
      if (deveReconectar) {
        console.log('🔄 Reconectando em 5 segundos...');
        setTimeout(iniciarBot, 5000);
      } else {
        console.log('🚫 Sessão encerrada. Escaneie o QR novamente.');
        const authPath = path.join(__dirname, 'auth_info');
        if (fs.existsSync(authPath)) fs.rmSync(authPath, { recursive: true, force: true });
        setTimeout(iniciarBot, 2000);
      }
    }
  });

  sock.ev.on('creds.update', saveCreds);


  // ── Mensagens ────────────────────────────────────────────────
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const isGrupo = msg.key.remoteJid.endsWith('@g.us');
      if (!isGrupo) continue;
      if (!db.grupoPermitido(msg.key.remoteJid)) continue;

      const grupoId = msg.key.remoteJid;
      const usuarioId = msg.key.participant || msg.key.remoteJid;
      const chaveConversa = `${grupoId}|${usuarioId}`;
      const gatilho = db.getConfig('palavra_gatilho') || 'menu';

      // ── Ignorar por aqui — votos de enquete tratados em messages.update ──

      // ── Texto digitado ────────────────────────────────────
      const textoMsg = extrairTexto(msg);
      if (!textoMsg) continue;

      // Gatilho do menu
      if (textoMsg.trim().toLowerCase() === gatilho.toLowerCase()) {
        const problemas = db.listarProblemas();
        if (problemas.length === 0) {
          await enviarMensagem(grupoId, '⚠️ Nenhum problema cadastrado ainda.');
          continue;
        }

        await enviarListaInterativa(grupoId, problemas, msg);

        // Guardar sessão (fallback: digitação de número)
        aguardandoSelecao.set(chaveConversa, {
          timestamp: Date.now(),
          problemas: problemas.map(p => p.id)
        });
        continue;
      }

      // ── Fallback: digitação de número ────────────────────
      const sessao = aguardandoSelecao.get(chaveConversa);
      if (sessao) {
        if (Date.now() - sessao.timestamp > TIMEOUT_MENU) {
          aguardandoSelecao.delete(chaveConversa);
          continue;
        }
        const numero = parseInt(textoMsg.trim());
        if (!isNaN(numero) && numero >= 1 && numero <= sessao.problemas.length) {
          const problema = db.buscarProblema(sessao.problemas[numero - 1]);
          if (problema) {
            await enviarResposta(grupoId, problema, msg);
            aguardandoSelecao.delete(chaveConversa);
          }
        } else {
          const msgErro = db.getConfig('mensagem_nao_encontrado');
          await enviarMensagem(grupoId, msgErro, msg);
        }
      }
    }
  });
}

// ── Envia menu como texto numerado ───────────────────────────────
async function enviarListaInterativa(para, problemas, msgOrigem = null) {
  const boasVindas = db.getConfig('mensagem_boas_vindas') || '👋 Selecione o problema:';
  let menu = `${boasVindas}\n\n`;
  problemas.forEach((p, i) => { menu += `*${i + 1}.* ${p.titulo}\n`; });
  menu += '\n_Digite o número da opção_';
  await enviarMensagem(para, menu, msgOrigem);
}

function extrairTexto(msg) {
  return (
    msg.message?.conversation ||
    msg.message?.extendedTextMessage?.text ||
    msg.message?.imageMessage?.caption ||
    msg.message?.videoMessage?.caption ||
    ''
  );
}

async function enviarResposta(para, problema, msgOrigem = null) {
  if (!sock) return;
  try {
    const texto = `*📋 ${problema.titulo}*\n\n${problema.resposta}`;
    const imgPath = problema.imagem
      ? path.join(__dirname, 'uploads', problema.imagem)
      : null;

    if (imgPath && fs.existsSync(imgPath)) {
      await sock.sendMessage(para, {
        image: fs.readFileSync(imgPath),
        caption: texto,
        ...(msgOrigem ? { quoted: msgOrigem } : {})
      });
    } else {
      await sock.sendMessage(para, {
        text: texto,
        ...(msgOrigem ? { quoted: msgOrigem } : {})
      });
    }
  } catch (err) {
    console.error('Erro ao enviar resposta:', err.message);
  }
}

async function enviarMensagem(para, texto, msgOrigem = null) {
  if (!sock) return;
  try {
    await sock.sendMessage(para, {
      text: texto,
      ...(msgOrigem ? { quoted: msgOrigem } : {})
    });
  } catch (err) {
    console.error('Erro ao enviar mensagem:', err.message);
  }
}

async function desconectar() {
  if (sock) {
    await sock.logout();
    sock = null;
    emitirStatus('desconectado');
  }
}

module.exports = { iniciarBot, getStatus, getQR, setIO, desconectar };
