const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'dados.json');

// Estrutura padrão do banco
const PADRAO = {
  problemas: [],
  config: {
    palavra_gatilho: 'menu',
    mensagem_boas_vindas: '👋 Olá! Sou o assistente de suporte técnico.\nSelecione o problema abaixo:',
    mensagem_footer: '💬 Digite o número da opção desejada',
    mensagem_nao_encontrado: '❌ Opção inválida. Digite *menu* para ver as opções.'
  },
  grupos_permitidos: [],
  proximo_id: 1
};

function carregar() {
  if (!fs.existsSync(DB_FILE)) {
    salvar(PADRAO);
    return JSON.parse(JSON.stringify(PADRAO));
  }
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return JSON.parse(JSON.stringify(PADRAO));
  }
}

function salvar(dados) {
  fs.writeFileSync(DB_FILE, JSON.stringify(dados, null, 2), 'utf8');
}

module.exports = {
  // ── Problemas ──────────────────────────────────────────
  listarProblemas() {
    return carregar().problemas.filter(p => p.ativo);
  },

  listarTodos() {
    return carregar().problemas;
  },

  buscarProblema(id) {
    id = parseInt(id);
    return carregar().problemas.find(p => p.id === id) || null;
  },

  criarProblema(titulo, resposta) {
    const dados = carregar();
    const novo = {
      id: dados.proximo_id++,
      titulo,
      resposta,
      imagem: null,
      ativo: true,
      criado_em: new Date().toISOString()
    };
    dados.problemas.push(novo);
    salvar(dados);
    return novo;
  },

  editarProblema(id, titulo, resposta, ativo) {
    id = parseInt(id);
    const dados = carregar();
    const idx = dados.problemas.findIndex(p => p.id === id);
    if (idx === -1) return false;
    dados.problemas[idx] = { ...dados.problemas[idx], titulo, resposta, ativo: ativo == 1 || ativo === true };
    salvar(dados);
    return true;
  },

  salvarImagem(id, nomeArquivo) {
    id = parseInt(id);
    const dados = carregar();
    const idx = dados.problemas.findIndex(p => p.id === id);
    if (idx === -1) return false;
    dados.problemas[idx].imagem = nomeArquivo;
    salvar(dados);
    return true;
  },

  excluirProblema(id) {
    id = parseInt(id);
    const dados = carregar();
    dados.problemas = dados.problemas.filter(p => p.id !== id);
    salvar(dados);
    return true;
  },

  // ── Config ─────────────────────────────────────────────
  getConfig(chave) {
    return carregar().config[chave] ?? null;
  },

  setConfig(chave, valor) {
    const dados = carregar();
    dados.config[chave] = valor;
    salvar(dados);
  },

  todasConfigs() {
    return carregar().config;
  },

  // ── Grupos ─────────────────────────────────────────────
  listarGrupos() {
    return carregar().grupos_permitidos;
  },

  adicionarGrupo(grupo_id, nome) {
    const dados = carregar();
    const existe = dados.grupos_permitidos.find(g => g.grupo_id === grupo_id);
    if (existe) { existe.nome = nome; }
    else { dados.grupos_permitidos.push({ grupo_id, nome, ativo: true }); }
    salvar(dados);
  },

  removerGrupo(grupo_id) {
    const dados = carregar();
    dados.grupos_permitidos = dados.grupos_permitidos.filter(g => g.grupo_id !== grupo_id);
    salvar(dados);
  },

  grupoPermitido(grupo_id) {
    const dados = carregar();
    if (dados.grupos_permitidos.length === 0) return true;
    return dados.grupos_permitidos.some(g => g.grupo_id === grupo_id && g.ativo);
  }
};
