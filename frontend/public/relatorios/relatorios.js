/**
 * relatorios.js
 * Gerencia a lógica da visualização de 2 colunas do Módulo "Logística"
 */

var API_BASE = window.API_BASE || window.location.origin;

function confirmarSaidaDaTela(e) {
    const msg = "As alterações não salvas serão perdidas. Deseja realmente sair?";
    e.preventDefault();
    e.returnValue = msg;
    return msg;
}

if (typeof window.relatoriosDict === 'undefined') {
    window.relatoriosDict = {
        "formacao": {
            title: "Manutenção de Pedidos / Formação de Cargas",
            desc: "Organizar os pedidos para formação de cargas e planejamento de rota de entrega."
        },
        "romaneio": {
            title: "Romaneio",
            desc: "Gerar documento com informações da carga montada para transporte e frotista."
        },
        "resumo": {
            title: "Resumo de Produtos",
            desc: "Resumo consolidado e somatório de produtos baseados em uma Carga montada."
        },
        "captacao": {
            title: "Relatório p/ Captação de Pedidos",
            desc: "Acompanhamento de clientes para prospecção baseada no período de compras."
        },
        "historico": {
            title: "Histórico de Cargas",
            desc: "Cargas faturadas ou arquivadas."
        },
        "retiradas": {
            title: "Manutenção de Retiradas",
            desc: "Organizar e agrupar os pedidos de retirada do dia."
        },
        "historico-retiradas": {
            title: "Histórico de Retiradas",
            desc: "Agrupamentos de retiradas finalizados ou arquivados."
        }
    };
}

window.activeRelatorio = window.activeRelatorio || "formacao";
window.cargaEmGerenciamento = window.cargaEmGerenciamento || null;
window.numCargaAtiva = window.numCargaAtiva || null;

// DOM Elements
window.menuBtns = document.querySelectorAll('.relatorios-menu button');
window.uiTitle = document.getElementById("relatorio-titulo-view");
window.uiDesc = document.getElementById("relatorio-desc-view");
window.thead = document.getElementById("tabela-head");
window.tbody = document.getElementById("tabela-body");
window.loadingEl = document.getElementById("loading");
window.emptyStateEl = document.getElementById("empty-state");

// Botões (Sendo dinâmicos, buscaremos via document quando necessário ou atualizaremos a ref)
window.btnNovo = document.getElementById("btn-novo");
window.btnExport = document.getElementById("btn-export-pdf");
window.inputSearch = document.getElementById("relatorio-pesquisa");

document.addEventListener("DOMContentLoaded", () => {
    // Registra clique no menu lateral
    window.menuBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            // Remove active dos outros
            window.menuBtns.forEach(b => b.classList.remove('active'));
            // Coloca active no atual
            e.currentTarget.classList.add('active');

            window.activeRelatorio = e.currentTarget.dataset.rel;
            renderRelatorioView(window.activeRelatorio);
        });
    });

    // Primeira carga
    renderRelatorioView(window.activeRelatorio);
});

async function renderRelatorioView(relKey) {
    if(!relKey) return;
    window.activeRelatorio = relKey;
    // 1. Altera Cabeçalho
    uiTitle.textContent = window.relatoriosDict[relKey].title;
    uiDesc.textContent = window.relatoriosDict[relKey].desc;

    // 2. Limpa Tabela
    thead.innerHTML = "";
    tbody.innerHTML = "";
    const oldFiltros = document.getElementById('filtros-avancados-captacao');
    if (oldFiltros) oldFiltros.remove();
    const oldPaginator = document.getElementById('paginacao-captacao');
    if (oldPaginator) oldPaginator.remove();
    emptyStateEl.style.display = "none";
    loadingEl.style.display = "block";

    // 3. Invoca a lógica de renderização específica
    try {
        if (relKey === "formacao") {
            await renderFormacaoCargas();
        } else if (relKey === "romaneio") {
            await renderRomaneio();
        } else if (relKey === "resumo") {
            await renderResumoProdutos();
        } else if (relKey === "captacao") {
            await renderCaptacaoPedidos();
        } else if (relKey === "historico") {
            await renderHistoricoCargas();
        } else if (relKey === "retiradas") {
            await renderRetiradas();
        } else if (relKey === "historico-retiradas") {
            await renderHistoricoRetiradas();
        }
    } catch (err) {
        console.error("Erro ao carregar relatório:", err);
        emptyStateEl.textContent = "Erro ao carregar dados do relatório.";
        emptyStateEl.style.display = "block";
    } finally {
        loadingEl.style.display = "none";
    }
}

// -----------------------------------------------------
// FUNÇÃO PADRÃO PARA LISTA DE CARGAS
// -----------------------------------------------------

async function renderStandardCargaList(tipo) {
    window.removeEventListener('beforeunload', confirmarSaidaDaTela);
    cargaEmGerenciamento = null;
    numCargaAtiva = null;
    document.getElementById('painel-gerenciar-carga').style.display = 'none';
    document.getElementById('painel-listagem').style.display = 'block';

    const btnNovoRef = document.getElementById("btn-novo");
    btnNovoRef.style.display = 'inline-block';

    // Remove listners antigos clonando o botão
    const oldBtn = btnNovoRef;
    const newBtn = oldBtn.cloneNode(true);
    oldBtn.parentNode.replaceChild(newBtn, oldBtn);
    
    if (activeRelatorio === "formacao") {
        newBtn.textContent = "+ Nova Carga";
        newBtn.addEventListener('click', abrirModalNovaCarga);
    } else if (activeRelatorio === "retiradas") {
        newBtn.textContent = "+ Nova Retirada";
        newBtn.addEventListener('click', abrirModalNovaRetirada);
    } else {
        newBtn.style.display = 'none';
    }

    const isRetTab = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
    const labelNum = isRetTab ? "Nº Retirada" : "Nº Carga";
    const labelData = isRetTab ? "Data Retirada" : "Data Carregamento";
    const labelDesc = isRetTab ? "Observação" : "Nome / Descrição";

    let ths = `
        <th style="width: 40px; text-align: center;"><input type="checkbox" id="chk-all-cargas"></th>
        <th>${labelNum}</th>
    `;
    if (!isRetTab) {
        ths += `<th>${labelDesc}</th>`;
    }
    ths += `<th>Data Cadastro</th>`;
    if (activeRelatorio === 'historico' || activeRelatorio === 'historico-retiradas' || activeRelatorio === 'retiradas') {
        ths += `<th>${labelData}</th>`;
    }
    if (isRetTab) {
        ths += `<th>${labelDesc}</th>`;
    }
    ths += `<th>Ações</th>`;

    thead.innerHTML = `<tr>${ths}</tr>`;

    try {
        let urlToFetch = `${API_BASE}/api/relatorios/cargas`;
        if (activeRelatorio === 'historico') {
            urlToFetch = `${API_BASE}/api/relatorios/cargas/historico`;
        } else if (activeRelatorio === 'retiradas') {
            urlToFetch = `${API_BASE}/api/retiradas`;
        } else if (activeRelatorio === 'historico-retiradas') {
            urlToFetch = `${API_BASE}/api/retiradas/historico`;
        }

        const resp = await fetch(urlToFetch, {
            headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
        });
        if (!resp.ok) throw new Error("Erro");
        const cargas = await resp.json();

        let alertContainer = document.getElementById('alerta-cargas-vencidas');
        if (!alertContainer) {
            alertContainer = document.createElement('div');
            alertContainer.id = 'alerta-cargas-vencidas';
            const tableWrap = document.querySelector('.os-table-wrap');
            if (tableWrap) {
                tableWrap.parentNode.insertBefore(alertContainer, tableWrap);
            }
        }
        alertContainer.innerHTML = "";

        if (cargas.length === 0) {
            emptyStateEl.style.display = "block";
            return;
        }

        cargas.sort((a, b) => b.id - a.id);

        if (activeRelatorio !== 'historico' && activeRelatorio !== 'historico-retiradas' && activeRelatorio !== 'resumo') {
            const isRetMsg = activeRelatorio === 'retiradas';
            const labelTipo = isRetMsg ? "Retiradas" : "Cargas";
            const tzOffset = new Date().getTimezoneOffset() * 60000;
            const hojeStrMsg = new Date(Date.now() - tzOffset).toISOString().split('T')[0];
            let vencidas = 0;
            let hoje = 0;
            cargas.forEach(c => {
                const dtCarr = isRetMsg ? c.data_retirada : c.data_carregamento;
                if (dtCarr) {
                    const d = dtCarr.split('T')[0];
                    if (d < hojeStrMsg) vencidas++;
                    else if (d === hojeStrMsg) hoje++;
                }
            });
            if (vencidas > 0 || hoje > 0) {
                let alertMsg = `Atenção: Existem `;
                if (vencidas > 0) alertMsg += `<strong>${vencidas}</strong> ${labelTipo.toLowerCase()} atrasadas/vencidas`;
                if (vencidas > 0 && hoje > 0) alertMsg += ` e `;
                if (hoje > 0) alertMsg += `<strong>${hoje}</strong> ${labelTipo.toLowerCase()} programadas para hoje`;
                alertMsg += `!`;
                alertContainer.innerHTML = `<div style="background-color: #fee2e2; border-left: 4px solid #ef4444; color: #b91c1c; padding: 12px 16px; margin-bottom: 16px; border-radius: 4px; font-weight: 500;">${alertMsg}</div>`;
            }
        }

        let html = "";
        cargas.forEach(c => {
            const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
            const numExibir = isRet ? c.numero_retirada : c.numero_carga;
            const nomeExibir = isRet ? c.nome_retirada : c.nome_carga;
            const dtCarr = isRet ? c.data_retirada : c.data_carregamento;

            const dispData = c.data_criacao ? new Date(c.data_criacao).toLocaleDateString('pt-BR') : "-";
            const dispDataCarregamento = dtCarr ? new Date(dtCarr).toLocaleDateString('pt-BR') : "-";

            let rowStyle = "";
            if (activeRelatorio !== 'historico' && activeRelatorio !== 'historico-retiradas' && activeRelatorio !== 'resumo') {
                if (dtCarr) {
                    const d = dtCarr.split('T')[0];
                    const tzOffset = new Date().getTimezoneOffset() * 60000;
                    const hojeStr = new Date(Date.now() - tzOffset).toISOString().split('T')[0];
                    if (d <= hojeStr) {
                        rowStyle = 'style="background-color: #fca5a5;"'; // destaque vermelho claro para vencidas e de hoje
                    }
                }
            }

            let trHtml = `
                <tr ${rowStyle}>
                    <td style="text-align: center;"><input type="checkbox" class="chk-carga-item" value="${c.id}"></td>
                    <td><strong>${numExibir || '-'}</strong></td>
            `;
            if (!isRet) {
                trHtml += `<td>${nomeExibir || '-'}</td>`;
            }
            trHtml += `<td>${dispData}</td>`;
            if (activeRelatorio === 'historico' || activeRelatorio === 'historico-retiradas' || activeRelatorio === 'retiradas') {
                trHtml += `<td>${dispDataCarregamento}</td>`;
            }
            if (isRet) {
                trHtml += `<td>${nomeExibir || '-'}</td>`;
            }
            trHtml += `
                    <td>
                       <button class="os-btn os-btn-sm os-btn-secondary btn-gerenciar-carga" data-id="${c.id}" data-nome="${numExibir}">${(activeRelatorio === 'historico' || activeRelatorio === 'historico-retiradas') ? 'Visualizar' : `Gerenciar / Ver ${tipo}`}</button>
                       ${(activeRelatorio === 'formacao' || activeRelatorio === 'retiradas') ? `<button class="os-btn os-btn-sm os-btn-danger btn-excluir-carga" data-id="${c.id}">Excluir</button>` : ''}
                    </td>
                </tr>
            `;
            html += trHtml;
        });
        tbody.innerHTML = html;

        document.querySelectorAll('.btn-gerenciar-carga').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const id = e.target.dataset.id;
                const nome = e.target.dataset.nome;
                abrirGerenciadorDeCarga(id, nome);
            });
        });

        document.querySelectorAll('.btn-excluir-carga').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = btn.dataset.id;
                const row = btn.closest('tr');
                const labelConf = activeRelatorio === 'retiradas' ? 'Retirada' : 'Carga';
                if (confirm(`Excluir definitivamente esta ${labelConf}?`)) {
                    const endpointDel = (activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas')
                        ? `${API_BASE}/api/retiradas/${id}`
                        : `${API_BASE}/api/relatorios/cargas/${id}`;
                    await fetch(endpointDel, {
                        method: "DELETE",
                        headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
                    });
                    if (row) row.remove();
                }
            });
        });
    } catch (e) {
        console.error(e);
        emptyStateEl.style.display = "block";
    }
}

async function renderFormacaoCargas() { await renderStandardCargaList("Carga"); }
async function renderRomaneio() { await renderStandardCargaList("Romaneio"); }
async function renderResumoProdutos() { await renderStandardCargaList("Resumo"); }
async function renderHistoricoCargas() { await renderStandardCargaList("Histórico"); }
async function renderRetiradas() { await renderStandardCargaList("Retirada"); }
async function renderHistoricoRetiradas() { await renderStandardCargaList("Histórico de Retirada"); }

window.dadosCaptacao = [];
window.filtrosCaptacao = { geral: "", aprox: "", cliente: "", vendedor: "" };
window.ordemCaptacao = { col: null, desc: false };

async function renderCaptacaoPedidos() {
    window.cargaEmGerenciamento = null;
    window.numCargaAtiva = null;
    document.getElementById('painel-gerenciar-carga').style.display = 'none';
    document.getElementById('painel-listagem').style.display = 'block';

    const btnNovoRef = document.getElementById("btn-novo");
    btnNovoRef.style.display = 'none'; // Não tem "Nova Carga" aqui

    const oldFiltros = document.getElementById('filtros-avancados-captacao');
    if (oldFiltros) oldFiltros.remove();

    const divFiltros = document.createElement('div');
    divFiltros.id = 'filtros-avancados-captacao';
    divFiltros.style.cssText = "display: flex; gap: 10px; margin-bottom: 15px; padding: 15px; background: var(--os-bg-secondary); border-radius: 8px; border: 1px solid var(--os-border); align-items: center; flex-wrap: wrap;";
    divFiltros.innerHTML = `
        <div style="flex:1; min-width: 120px;">
            <label style="display:block; font-size: 11px; margin-bottom:4px; font-weight: 600;">Rota Geral</label>
            <input type="text" class="os-input os-input-sm" data-f="geral" placeholder="Filtrar..." oninput="filtrarCaptacao(this)">
        </div>
        <div style="flex:1; min-width: 120px;">
            <label style="display:block; font-size: 11px; margin-bottom:4px; font-weight: 600;">Rota Aprox.</label>
            <input type="text" class="os-input os-input-sm" data-f="aprox" placeholder="Filtrar..." oninput="filtrarCaptacao(this)">
        </div>
        <div style="flex:1; min-width: 120px;">
            <label style="display:block; font-size: 11px; margin-bottom:4px; font-weight: 600;">Vendedor</label>
            <select class="os-select os-select-sm" id="filtro-vendedor-captacao" data-f="vendedor" onchange="filtrarCaptacao(this)" style="width: 100%;">
                <option value="">Todos</option>
            </select>
        </div>
        <div style="flex:1; min-width: 120px;">
            <label style="display:block; font-size: 11px; margin-bottom:4px; font-weight: 600;">Cliente/Cód.</label>
            <input type="text" class="os-input os-input-sm" data-f="cliente" placeholder="Código ou Nome..." oninput="filtrarCaptacao(this)">
        </div>
        <div style="flex:1; min-width: 120px;">
            <label style="display:block; font-size: 11px; margin-bottom:4px; font-weight: 600;">Município</label>
            <input type="text" class="os-input os-input-sm" data-f="municipio" placeholder="Filtrar..." oninput="filtrarCaptacao(this)">
        </div>
    `;
    const containerTabela = thead.closest('.os-table-wrap');
    containerTabela.parentNode.insertBefore(divFiltros, containerTabela);

    // Carregar vendedores do backend para popular o filtro
    try {
        const respVend = await fetch(`${API_BASE}/vendedores`, {
            headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
        });
        if (respVend.ok) {
            const vends = await respVend.json();
            const selVendedor = document.getElementById('filtro-vendedor-captacao');
            if (selVendedor) {
                // Filtra apenas ativos
                vends.filter(v => v.ativo).forEach(v => {
                    const opt = document.createElement('option');
                    opt.value = (v.nome || "").toLowerCase();
                    opt.textContent = v.nome;
                    selVendedor.appendChild(opt);
                });
                // Restaura filtro anterior se houver
                if (window.filtrosCaptacao && window.filtrosCaptacao.vendedor) {
                    selVendedor.value = window.filtrosCaptacao.vendedor;
                }
            }
        }
    } catch (err) {
        console.error("Erro ao carregar vendedores:", err);
    }

    window.paginaCaptacao = 1;

    thead.innerHTML = `
        <tr>
            <th style="font-size: 11px; white-space: normal; min-width: 70px; cursor: pointer;" onclick="ordenarCaptacao('rota_geral')">Rota<br>Geral</th>
            <th style="font-size: 11px; white-space: normal; min-width: 70px; cursor: pointer;" onclick="ordenarCaptacao('rota_aproximacao')">Rota<br>Aprox.</th>
            <th style="font-size: 11px; white-space: nowrap; cursor: pointer;" onclick="ordenarCaptacao('vendedor')">Vendedor</th>
            <th style="font-size: 11px; white-space: nowrap; cursor: pointer;" onclick="ordenarCaptacao('codigo_cliente')">Cód.</th>
            <th style="font-size: 11px; min-width: 150px; cursor: pointer;" onclick="ordenarCaptacao('cliente')">Cliente</th>
            <th style="font-size: 11px; min-width: 120px; cursor: pointer;" onclick="ordenarCaptacao('nome_fantasia')">Nome Fantasia</th>
            <th style="font-size: 11px; min-width: 130px; white-space: normal; word-break: break-word; cursor: pointer;" onclick="ordenarCaptacao('municipio')">Município</th>
            <th style="font-size: 10px; width: 60px; white-space: normal; padding: 4px; cursor: pointer;" onclick="ordenarCaptacao('data_ultima_compra')">Última Compra</th>
            <th style="font-size: 10px; width: 50px; white-space: normal; padding: 4px; text-align: center; cursor: pointer;" onclick="ordenarCaptacao('periodo_em_dias')">Período (Dias)</th>
            <th style="font-size: 10px; width: 60px; white-space: normal; padding: 4px; cursor: pointer;" onclick="ordenarCaptacao('data_previsao_proxima')">Previsão Próxima</th>
            <th style="font-size: 11px; width: 60px; text-align: center; padding: 4px; cursor: pointer;" onclick="ordenarCaptacao('ativo')">Status</th>
        </tr>
    `;

    try {
        const resp = await fetch(`${API_BASE}/captacao-pedidos`, {
            headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
        });
        if (!resp.ok) throw new Error("Erro ao buscar captação");
        window.dadosCaptacao = await resp.json();

        desenharTabelaCaptacao();
        
    } catch (e) {
        console.error(e);
        emptyStateEl.textContent = "Erro ao carregar dados de captação.";
        emptyStateEl.style.display = "block";
    }
}

function filtrarCaptacao(el) {
    window.filtrosCaptacao[el.dataset.f] = el.value.toLowerCase();
    desenharTabelaCaptacao();
}

function ordenarCaptacao(col) {
    if (window.ordemCaptacao.col === col) {
        window.ordemCaptacao.desc = !window.ordemCaptacao.desc;
    } else {
        window.ordemCaptacao.col = col;
        window.ordemCaptacao.desc = false;
    }
    
    window.dadosCaptacao.sort((a, b) => {
        let va = a[col] || "";
        let vb = b[col] || "";
        
        if (col === 'periodo_em_dias' || col === 'dias_sem_comprar') {
            va = parseInt(va) || 0;
            vb = parseInt(vb) || 0;
        } else if (col === 'data_ultima_compra' || col === 'data_previsao_proxima') {
            const pA = (typeof va === 'string' && va.includes('/')) ? va.split('/') : [];
            const pB = (typeof vb === 'string' && vb.includes('/')) ? vb.split('/') : [];
            va = pA.length === 3 ? new Date(+pA[2], pA[1]-1, +pA[0]).getTime() : 0;
            vb = pB.length === 3 ? new Date(+pB[2], pB[1]-1, +pB[0]).getTime() : 0;
        } else {
            va = va.toString().toLowerCase();
            vb = vb.toString().toLowerCase();
        }

        if (va < vb) return window.ordemCaptacao.desc ? 1 : -1;
        if (va > vb) return window.ordemCaptacao.desc ? -1 : 1;
        return 0;
    });
    
    desenharTabelaCaptacao();
}

window.paginaCaptacao = 1;
window.mudarPaginaCaptacao = function(dir) {
    window.paginaCaptacao += dir;
    desenharTabelaCaptacao();
}

function desenharTabelaCaptacao() {
    let dados = window.dadosCaptacao || [];
    const f = window.filtrosCaptacao;
    
    if (f.geral) dados = dados.filter(d => (d.rota_geral || "").toLowerCase().includes(f.geral));
    if (f.aprox) dados = dados.filter(d => (d.rota_aproximacao || "").toLowerCase().includes(f.aprox));
    if (f.vendedor) dados = dados.filter(d => (d.vendedor || "").toLowerCase().includes(f.vendedor));
    if (f.municipio) dados = dados.filter(d => (d.municipio || "").toLowerCase().includes(f.municipio));
    if (f.cliente) {
        dados = dados.filter(d => 
            (d.cliente || "").toLowerCase().includes(f.cliente) || 
            (d.codigo_cliente || "").toString().toLowerCase().includes(f.cliente)
        );
    }
    
    const oldPaginator = document.getElementById('paginacao-captacao');
    if (oldPaginator) oldPaginator.remove();

    if (dados.length === 0) {
        tbody.innerHTML = "";
        emptyStateEl.style.display = "block";
        return;
    }
    emptyStateEl.style.display = "none";

    const LIMIT = 30;
    const totalPages = Math.ceil(dados.length / LIMIT);
    if (window.paginaCaptacao > totalPages) window.paginaCaptacao = totalPages;
    if (window.paginaCaptacao < 1) window.paginaCaptacao = 1;

    const startIndex = (window.paginaCaptacao - 1) * LIMIT;
    const paginatedDados = dados.slice(startIndex, startIndex + LIMIT);

    let html = "";
    paginatedDados.forEach(d => {
        let badgeBg = d.ativo ? "#16a34a" : "#dc2626"; // Verde se ativo, senão vermelho para a badge de status de cadastro
        let badgeText = "white";
        let statusLabel = d.ativo ? "Ativo" : "Inativo";
        
        let rowBgColor = "transparent";
        switch (d.status_cor) {
            case "verde": rowBgColor = "#dcfce7"; break;
            case "amarelo": rowBgColor = "#fef3c7"; break;
            case "vermelho": rowBgColor = "#fee2e2"; break;
            case "cinza": rowBgColor = "#f3f4f6"; break;
        }

        html += `
            <tr style="background-color: ${rowBgColor};">
                <td style="font-size: 11px; padding: 6px 4px; white-space: normal; word-break: break-word;">${d.rota_geral || '-'}</td>
                <td style="font-size: 11px; padding: 6px 4px; white-space: normal; word-break: break-word;">${d.rota_aproximacao || '-'}</td>
                <td style="font-size: 11px; padding: 6px 4px;">${d.vendedor || '-'}</td>
                <td style="font-size: 11px; padding: 6px 4px;"><strong>${d.codigo_cliente || '-'}</strong></td>
                <td style="font-size: 11px; padding: 6px 4px;">${d.cliente || '-'}</td>
                <td style="font-size: 11px; padding: 6px 4px;">${d.nome_fantasia || '-'}</td>
                <td style="font-size: 11px; padding: 6px 4px; white-space: normal; word-break: break-word;">${d.municipio || '-'}</td>
                <td style="font-size: 10px; padding: 6px 2px; white-space: nowrap;">${d.data_ultima_compra || '-'}</td>
                <td style="font-size: 10px; padding: 6px 2px; text-align: center;">${d.periodo_em_dias || '-'}</td>
                <td style="font-size: 10px; padding: 6px 2px; white-space: nowrap; font-weight: 600; color: #1e3a8a;">${d.data_previsao_proxima || '-'}</td>
                <td style="font-size: 11px; padding: 6px 4px; text-align: center;">
                    <span style="background-color: ${badgeBg}; color: ${badgeText}; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 10px;">
                        ${statusLabel}
                    </span>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = html;

    if (totalPages > 1) {
        const paginatorHtml = `
            <div id="paginacao-captacao" style="display: flex; justify-content: center; align-items: center; gap: 15px; margin-top: 15px;">
                <button class="os-btn os-btn-sm os-btn-secondary" onclick="mudarPaginaCaptacao(-1)" ${window.paginaCaptacao === 1 ? 'disabled' : ''}>Anterior</button>
                <span style="font-size: 12px; font-weight: 600;">Página ${window.paginaCaptacao} de ${totalPages}</span>
                <button class="os-btn os-btn-sm os-btn-secondary" onclick="mudarPaginaCaptacao(1)" ${window.paginaCaptacao === totalPages ? 'disabled' : ''}>Próxima</button>
            </div>
        `;
        const containerTabela = tbody.closest('.os-table-wrap');
        containerTabela.insertAdjacentHTML('afterend', paginatorHtml);
    }
}

function abrirModalNovaCarga() {
    const modalNovaCarga = document.getElementById('modal-nova-carga');
    modalNovaCarga.classList.add('active');

    const inNome = document.getElementById('input-nova-carga-nome');
    inNome.value = '';

    const closeNovaCarga = () => modalNovaCarga.classList.remove('active');
    document.getElementById('modal-nova-carga-close').onclick = closeNovaCarga;
    document.getElementById('btn-cancelar-nova-carga').onclick = closeNovaCarga;

    const btnSalvar = document.getElementById('btn-salvar-nova-carga');
    const newBtnSalvar = btnSalvar.cloneNode(true);
    btnSalvar.parentNode.replaceChild(newBtnSalvar, btnSalvar);

    newBtnSalvar.addEventListener('click', async () => {
        const nomeCarga = inNome.value.trim();

        const nwResp = await fetch(`${API_BASE}/api/relatorios/cargas`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}`
            },
            body: JSON.stringify({ numero_carga: "", nome_carga: nomeCarga })
        });

        if (nwResp.ok) { closeNovaCarga(); renderFormacaoCargas(); }
        else { alert("Falha ao criar carga"); }
    });
}

async function abrirModalNovaRetirada() {
    const modal = document.getElementById('modal-nova-retirada');
    modal.classList.add('active');

    // Limpar campos e definir data atual como padrão
    document.getElementById('input-nova-retirada-nome').value = '';
    const dateInput = document.getElementById('input-nova-retirada-data');
    dateInput.value = new Date().toISOString().split('T')[0];

    const closeModal = () => modal.classList.remove('active');
    document.getElementById('modal-nova-retirada-close').onclick = closeModal;
    document.getElementById('btn-cancelar-nova-retirada').onclick = closeModal;

    const btnSalvar = document.getElementById('btn-salvar-nova-retirada');
    const newBtnSalvar = btnSalvar.cloneNode(true);
    btnSalvar.parentNode.replaceChild(newBtnSalvar, btnSalvar);

    newBtnSalvar.addEventListener('click', async () => {
        const nomeRetirada = document.getElementById('input-nova-retirada-nome').value.trim();
        const dataRetirada = dateInput.value;


        if (!dataRetirada) {
            alert("Selecione a data da retirada.");
            return;
        }

        const payload = {
            nome_retirada: nomeRetirada,
            numero_retirada: "",
            data_retirada: dataRetirada
        };

        const nwResp = await fetch(`${API_BASE}/api/retiradas`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}`
            },
            body: JSON.stringify(payload)
        });

        if (nwResp.ok) {
            closeModal();
            renderRetiradas();
        } else {
            try {
                const errData = await nwResp.json();
                alert("Falha ao criar lote de retirada: " + (errData.detail || JSON.stringify(errData)));
            } catch(e) {
                alert("Falha ao criar lote de retirada (Erro " + nwResp.status + ")");
            }
        }
    });
}

async function abrirModalConfigurarRetiradaPedido(linkId, numeroPedido, codigoCliente, nomeCliente, currentData) {
    const modal = document.getElementById('modal-configurar-retirada-pedido');
    modal.classList.add('active');

    let bens = []; // Declarado no escopo da funcao pai para ser visivel no listener

    // Limpar e definir inputs ocultos
    document.getElementById('input-config-retirada-item-id').value = linkId || '';
    document.getElementById('input-config-retirada-cliente-codigo').value = codigoCliente || '';
    document.getElementById('input-config-retirada-nome-terceiro').value = currentData.retirada_nome_terceiro || '';
    document.getElementById('input-config-retirada-veiculo-placa').value = currentData.retirada_veiculo_placa || '';
    document.getElementById('input-config-retirada-veiculo-modelo').value = currentData.retirada_veiculo_modelo || '';
    document.getElementById('input-config-retirada-horario').value = currentData.retirada_horario || '';
    document.getElementById('input-config-retirada-observacoes').value = currentData.observacoes || '';

    // Reset rádio buttons e habilitar/desabilitar conforme cadastro do cliente
    const isNaoCadastrado = !codigoCliente || 
                            codigoCliente.trim() === "" || 
                            codigoCliente === "null" ||
                            codigoCliente === "undefined" ||
                            codigoCliente.toLowerCase().includes("nao cadastrado") || 
                            codigoCliente.toLowerCase().includes("não cadastrado") ||
                            codigoCliente.toLowerCase().includes("nao_cadastrado") ||
                            codigoCliente.toLowerCase().includes("não_cadastrado");

    const radioRespCliente = document.querySelector('input[name="radio-config-retirada-resp"][value="CLIENTE"]');
    const radioVeiculoCadastrado = document.querySelector('input[name="radio-config-retirada-veiculo"][value="CADASTRADO"]');

    if (isNaoCadastrado) {
        radioRespCliente.disabled = true;
        radioRespCliente.parentElement.style.opacity = "0.5";
        document.querySelector('input[name="radio-config-retirada-resp"][value="TERCEIRO"]').checked = true;
        document.getElementById('group-config-retirada-nome-terceiro').style.display = 'block';

        radioVeiculoCadastrado.disabled = true;
        radioVeiculoCadastrado.parentElement.style.opacity = "0.5";
        document.querySelector('input[name="radio-config-retirada-veiculo"][value="TEMPORARIO"]').checked = true;
        document.getElementById('group-config-retirada-veiculo-temporario').style.display = 'block';
        document.getElementById('group-config-retirada-veiculo-cadastrado').style.display = 'none';

        const selectVeiculo = document.getElementById('select-config-retirada-veiculo-cadastrado');
        selectVeiculo.innerHTML = '<option value="">Cliente não cadastrado</option>';
    } else {
        radioRespCliente.disabled = false;
        radioRespCliente.parentElement.style.opacity = "1";
        radioVeiculoCadastrado.disabled = false;
        radioVeiculoCadastrado.parentElement.style.opacity = "1";

        const respVal = currentData.retirada_tipo || 'CLIENTE';
        document.querySelector(`input[name="radio-config-retirada-resp"][value="${respVal}"]`).checked = true;
        document.getElementById('group-config-retirada-nome-terceiro').style.display = respVal === 'TERCEIRO' ? 'block' : 'none';

        const hasVeiculoSalvo = currentData.retirada_veiculo_modelo || currentData.retirada_veiculo_placa;
        const hasPlaca = currentData.retirada_veiculo_placa;
        const veicMode = (hasVeiculoSalvo && hasPlaca) ? 'TEMPORARIO' : 'CADASTRADO';
        document.querySelector(`input[name="radio-config-retirada-veiculo"][value="${veicMode}"]`).checked = true;
        
        document.getElementById('group-config-retirada-veiculo-temporario').style.display = veicMode === 'TEMPORARIO' ? 'block' : 'none';
        document.getElementById('group-config-retirada-veiculo-cadastrado').style.display = veicMode === 'CADASTRADO' ? 'block' : 'none';
    }

    const closeModal = () => modal.classList.remove('active');
    document.getElementById('modal-configurar-retirada-close').onclick = closeModal;
    document.getElementById('btn-cancelar-config-retirada').onclick = closeModal;

    // Listeners do tipo de responsavel
    const radiosResp = document.querySelectorAll('input[name="radio-config-retirada-resp"]');
    radiosResp.forEach(r => {
        r.onchange = (e) => {
            const val = e.target.value;
            document.getElementById('group-config-retirada-nome-terceiro').style.display = val === 'TERCEIRO' ? 'block' : 'none';
        };
    });

    // Listeners do tipo de veiculo
    const radiosVeiculo = document.querySelectorAll('input[name="radio-config-retirada-veiculo"]');
    radiosVeiculo.forEach(r => {
        r.onchange = (e) => {
            const val = e.target.value;
            if (val === 'TEMPORARIO') {
                document.getElementById('group-config-retirada-veiculo-temporario').style.display = 'block';
                document.getElementById('group-config-retirada-veiculo-cadastrado').style.display = 'none';
                
                document.querySelector('input[name="radio-config-retirada-resp"][value="TERCEIRO"]').checked = true;
                document.getElementById('group-config-retirada-nome-terceiro').style.display = 'block';
                if (!document.getElementById('input-config-retirada-nome-terceiro').value) {
                    document.getElementById('input-config-retirada-nome-terceiro').focus();
                }
            } else {
                document.getElementById('group-config-retirada-veiculo-temporario').style.display = 'none';
                document.getElementById('group-config-retirada-veiculo-cadastrado').style.display = 'block';
            }
        };
    });

    // Carregar bens móveis do cliente (apenas se cadastrado)
    const selectVeiculo = document.getElementById('select-config-retirada-veiculo-cadastrado');
    if (!isNaoCadastrado && codigoCliente) {
        selectVeiculo.innerHTML = '<option value="">Carregando veículos...</option>';
        try {
            const r = await fetch(`${API_BASE}/cliente/${codigoCliente}`, {
                headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
            });
            if (r.ok) {
                const cliente = await r.json();
                bens = cliente.bens_moveis || [];
                let terceiros = cliente.outras_veiculos_terceiros || [];
                
                if (bens.length === 0 && terceiros.length === 0) {
                    selectVeiculo.innerHTML = '<option value="">Nenhum veículo cadastrado no cliente</option>';
                    document.querySelector('input[name="radio-config-retirada-veiculo"][value="TEMPORARIO"]').checked = true;
                    document.getElementById('group-config-retirada-veiculo-temporario').style.display = 'block';
                    document.getElementById('group-config-retirada-veiculo-cadastrado').style.display = 'none';
                } else {
                    let opts = '<option value="">Selecione um Veículo Cadastrado...</option>';
                    if (bens.length > 0) {
                        opts += '<optgroup label="Bens Móveis (Cliente)">';
                        bens.forEach((b, idx) => {
                            const txt = `${b.marca || ''} ${b.modelo || ''}`.trim() || `Veículo #${idx + 1}`;
                            const selected = (txt === currentData.retirada_veiculo_modelo) ? 'selected' : '';
                            opts += `<option value="${txt}" data-tipo="CLIENTE" ${selected}>${txt}</option>`;
                        });
                        opts += '</optgroup>';
                    }
                    if (terceiros.length > 0) {
                        opts += '<optgroup label="Veículos de Terceiros">';
                        terceiros.forEach((t, idx) => {
                            const txt = `${t.veiculo || ''} ${t.placa || ''}`.trim() || `Terceiro #${idx + 1}`;
                            const selected = (txt === currentData.retirada_veiculo_modelo) ? 'selected' : '';
                            opts += `<option value="${txt}" data-tipo="TERCEIRO" data-nome="${t.nome_terceiro || ''}" ${selected}>${txt}</option>`;
                        });
                        opts += '</optgroup>';
                    }
                    selectVeiculo.innerHTML = opts;
                }
            } else {
                selectVeiculo.innerHTML = '<option value="">Não foi possível obter veículos do cliente</option>';
                document.querySelector('input[name="radio-config-retirada-veiculo"][value="TEMPORARIO"]').checked = true;
                document.getElementById('group-config-retirada-veiculo-temporario').style.display = 'block';
                document.getElementById('group-config-retirada-veiculo-cadastrado').style.display = 'none';
                bens = [];
            }
        } catch(e) {
            console.error("Erro ao carregar bens moveis:", e);
            selectVeiculo.innerHTML = '<option value="">Erro ao carregar veículos</option>';
            bens = [];
        }
    }
    
    selectVeiculo.addEventListener('change', (e) => {
        const opt = e.target.options[e.target.selectedIndex];
        if (opt && opt.dataset.tipo === 'TERCEIRO') {
            document.querySelector('input[name="radio-config-retirada-resp"][value="TERCEIRO"]').checked = true;
            document.getElementById('group-config-retirada-nome-terceiro').style.display = 'block';
            if (opt.dataset.nome) {
                document.getElementById('input-config-retirada-nome-terceiro').value = opt.dataset.nome;
            }
        }
    });

    const btnSalvar = document.getElementById('btn-salvar-config-retirada');
    const newBtnSalvar = btnSalvar.cloneNode(true);
    btnSalvar.parentNode.replaceChild(newBtnSalvar, btnSalvar);

    newBtnSalvar.addEventListener('click', async () => {
        const tipoResp = document.querySelector('input[name="radio-config-retirada-resp"]:checked').value;
        const nomeTerceiro = document.getElementById('input-config-retirada-nome-terceiro').value.trim();
        if (tipoResp === 'TERCEIRO' && !nomeTerceiro) {
            alert("Preencha o nome do terceiro autorizado.");
            return;
        }

        const tipoVeiculo = document.querySelector('input[name="radio-config-retirada-veiculo"]:checked').value;
        const veiculoClienteSel = selectVeiculo.value;
        const placaTemp = document.getElementById('input-config-retirada-veiculo-placa').value.trim();
        const modeloTemp = document.getElementById('input-config-retirada-veiculo-modelo').value.trim();

        const optSelecionada = selectVeiculo.options[selectVeiculo.selectedIndex];
        const hasOptions = Array.from(selectVeiculo.options).some(o => o.value !== "");
        if (tipoVeiculo === 'CADASTRADO' && hasOptions && !veiculoClienteSel) {
            alert("Selecione um veículo cadastrado.");
            return;
        }
        if (tipoVeiculo === 'TEMPORARIO' && !placaTemp) {
            alert("Preencha a placa do veículo temporário.");
            return;
        }
        if (tipoVeiculo === 'TEMPORARIO' && !modeloTemp) {
            alert("Preencha o modelo do veículo temporário.");
            return;
        }

        const horario = document.getElementById('input-config-retirada-horario').value;
        if (!horario) {
            alert("Por favor, preencha o Horário Previsto da Retirada.");
            return;
        }
        const obs = document.getElementById('input-config-retirada-observacoes').value.trim();

        let payload = {
            retirada_tipo: tipoResp,
            retirada_nome_terceiro: tipoResp === 'TERCEIRO' ? nomeTerceiro : null,
            retirada_veiculo_placa: tipoVeiculo === 'TEMPORARIO' ? placaTemp : null,
            retirada_veiculo_modelo: tipoVeiculo === 'TEMPORARIO' ? modeloTemp : veiculoClienteSel,
            retirada_horario: horario,
            observacoes: obs
        };

        newBtnSalvar.textContent = "Salvando...";
        newBtnSalvar.disabled = true;

        try {
            let activeLinkId = linkId;
            const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
            if (!activeLinkId) {
                // Vincula o pedido fisicamente ao lote primeiro
                const endpointAssoc = isRet 
                    ? `${API_BASE}/api/retiradas/${cargaEmGerenciamento}/pedidos`
                    : `${API_BASE}/api/relatorios/cargas/${cargaEmGerenciamento}/pedidos`;
                const assocResp = await fetch(endpointAssoc, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}`
                    },
                    body: JSON.stringify({ numero_pedido: numeroPedido, ordem_carregamento: 0 })
                });
                
                if (!assocResp.ok) {
                    const err = await assocResp.json();
                    alert("Erro ao associar o pedido: " + (err.detail || "Erro desconhecido"));
                    return;
                }
                const assocData = await assocResp.json();
                activeLinkId = isRet ? assocData.id : assocData.id_carga_pedido;
            }

            const endpointPut = isRet 
                ? `${API_BASE}/api/retiradas/pedidos/${activeLinkId}`
                : `${API_BASE}/api/relatorios/cargas/pedidos/${activeLinkId}`;
            const putResp = await fetch(endpointPut, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}`
                },
                body: JSON.stringify(payload)
            });

            if (putResp.ok) {
                closeModal();
                carregarPedidosDaCargaAtiva();
            } else {
                alert("Falha ao salvar configurações de retirada.");
            }
        } catch(e) {
            console.error("Erro ao salvar config:", e);
            alert("Erro de conexão ao salvar configurações.");
        } finally {
            newBtnSalvar.textContent = "Salvar Configurações";
            newBtnSalvar.disabled = false;
        }
    });
}

// -----------------------------------------------------
// FUNÇÕES DE SUB-TELA "Gerenciar Carga"
// -----------------------------------------------------

async function abrirGerenciadorDeCarga(idCarga, numCarga) {
    window.sugeridosIgnorados = [];
    window.addEventListener('beforeunload', confirmarSaidaDaTela);
    window.cargaEmGerenciamento = idCarga;
    window.numCargaAtiva = numCarga;
    document.getElementById('painel-listagem').style.display = 'none';
    document.getElementById('painel-gerenciar-carga').style.display = 'block';

    const uiActiveHeader = document.getElementById('titulo-carga-ativa');
    uiActiveHeader.innerHTML = 'Carregando detalhes da carga...';

    // Carregar Detalhes da Carga e Transportes
    try {
        const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
        const urlFetchCarga = isRet
            ? `${API_BASE}/api/retiradas/${idCarga}`
            : `${API_BASE}/api/relatorios/cargas/${idCarga}`;
        const [respCarga, respTransp, respStatus] = await Promise.all([
            fetch(urlFetchCarga, {
                headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
            }),
            fetch(`${API_BASE}/api/transporte`, {
                headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
            }),
            fetch(`${API_BASE}/api/pedidos/status`, {
                headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
            })
        ]);

        const carga = await respCarga.json();
        const transportes = await respTransp.json();
        const statusRaw = await respStatus.json();
        window.relatoriosStatusList = Array.isArray(statusRaw) ? statusRaw : (statusRaw.data || statusRaw.items || []);

        const dtVal = isRet ? carga.data_retirada : carga.data_carregamento;
        const dataCarregamentoVal = dtVal ? dtVal.split('T')[0] : "";

        const hojeStr = new Date().toISOString().split('T')[0];
        window.cargaAtivaReadOnly = activeRelatorio === 'historico-retiradas' || activeRelatorio === 'historico' || activeRelatorio === 'resumo';

        let transpOptions = '<option value="">Selecione um Transporte...</option>';
        transportes.forEach(t => {
            const selected = (t.id === carga.id_transporte) ? 'selected' : '';
            transpOptions += `<option value="${t.id}" ${selected}>${t.transportadora} - ${t.motorista} (${t.veiculo_placa})</option>`;
        });

        if (activeRelatorio === "formacao") {
            const firstPed = (carga.pedidos_detalhes && carga.pedidos_detalhes.length > 0) ? carga.pedidos_detalhes[0] : null;
            const filialFornecedor = firstPed ? (firstPed.fornecedor || "DISPET DISTRIBUIDORA") : "DISPET DISTRIBUIDORA";

            uiActiveHeader.style.display = 'block';
            uiActiveHeader.innerHTML = `
                <div class="compact-header-container">
                    <div class="compact-header-info">
                        <div class="ch-field" style="min-width: 150px;">
                            <label>FILIAL</label>
                            <input type="text" id="in-header-filial" class="os-input os-input-sm" value="${filialFornecedor}" disabled>
                        </div>
                        <div class="ch-field" style="width: 80px;">
                            <label>Nº Carga</label>
                            <input type="text" class="os-input os-input-sm" value="${numCarga}" disabled>
                        </div>
                    </div>
                </div>
            `;
        } else if (activeRelatorio === "retiradas" || activeRelatorio === "historico-retiradas") {
            uiActiveHeader.style.display = 'block';
            uiActiveHeader.innerHTML = `
                <div class="compact-header-container">
                    <div class="compact-header-info" style="align-items: center; flex-wrap: wrap;">
                        <div class="ch-field" style="min-width: 120px;">
                            <label>FILIAL</label>
                            <input type="text" class="os-input os-input-sm" value="DISPET DISTRIBUIDORA" disabled>
                        </div>
                        <div class="ch-field" style="width: 80px;">
                            <label>Nº Retirada</label>
                            <input type="text" class="os-input os-input-sm" value="${numCarga}" disabled>
                        </div>
                        <div class="ch-field">
                            <label>Data Retirada</label>
                            <input type="date" id="in-header-data" class="os-input os-input-sm" value="${dataCarregamentoVal}" ${window.cargaAtivaReadOnly ? 'disabled' : ''}>
                        </div>
                        <div class="ch-actions" style="margin-left: auto;">
                            ${(activeRelatorio === 'retiradas' && !window.cargaAtivaReadOnly) ? '<button class="os-btn os-btn-primary os-btn-sm" id="btn-save-carga-header">Salvar Data</button>' : ''}
                        </div>
                    </div>
                </div>
            `;
        } else {
            uiActiveHeader.style.display = 'block';
            uiActiveHeader.innerHTML = `
            <div class="compact-header-container">
                <div class="compact-header-info">
                    <div class="ch-field" style="min-width: 150px;">
                        <label>FILIAL</label>
                        <input type="text" id="in-header-filial" class="os-input os-input-sm" value="DISPET DISTRIBUIDORA" disabled>
                    </div>
                    <div class="ch-field" style="width: 80px;">
                        <label>Nº Carga</label>
                        <input type="text" class="os-input os-input-sm" value="${numCarga}" disabled>
                    </div>
                    <div class="ch-field">
                        <label>Data Carregamento</label>
                        <input type="date" id="in-header-data" class="os-input os-input-sm" value="${dataCarregamentoVal}" min="${hojeStr}" ${window.cargaAtivaReadOnly ? 'disabled' : ''}>
                    </div>
                    <div class="ch-field" style="flex: 1;">
                        <label>Transporte</label>
                        <select id="sel-header-transporte" class="os-input os-input-sm" ${window.cargaAtivaReadOnly ? 'disabled' : ''}>
                            ${transpOptions}
                        </select>
                    </div>
                    <div class="ch-actions">
                        ${(!window.cargaAtivaReadOnly) ? '<button class="os-btn os-btn-primary os-btn-sm" id="btn-save-carga-header">Salvar Tela</button>' : ''}
                    </div>
                </div>
                <div class="compact-header-info" style="margin-top: 10px;">
                    <div class="ch-field" style="flex: 1;">
                        <label>Observação da Carga</label>
                        <textarea id="in-header-observacao" class="os-input os-input-sm" style="resize: vertical; min-height: 40px;" ${window.cargaAtivaReadOnly ? 'disabled' : ''}>${carga.observacao || ''}</textarea>
                    </div>
                </div>
                <div id="totais-peso-header" style="margin-top: 10px; font-size: 13px; font-weight: 700; display: none; gap: 20px; padding-left: 165px;">
                    <span style="color: #1e40af;">TOTAL P. LÍQ: <span id="span-total-liq-header">0</span> kg</span>
                    <span style="color: #92400e;">TOTAL P. BRUTO: <span id="span-total-bruto-header">0</span> kg</span>
                </div>
            </div>
        `;
        }

        const saveItemsLogic = async (btnRef) => {
            const statusPromises = [];
            const ordemPromises = [];

            document.querySelectorAll('#tbody-pedidos-carga tr').forEach(row => {
                const id = row.querySelector('.in-ordem')?.dataset?.id;
                const statusSel = row.querySelector('.in-status');
                
                if (statusSel && statusSel.value && statusSel.value !== String(statusSel.dataset.original)) {
                     const idPedidoDb = statusSel.dataset.idPedido;
                     const numeroPedido = statusSel.dataset.numeroPedido || idPedidoDb;
                     statusPromises.push(
                         fetch(`${API_BASE}/api/pedidos/${idPedidoDb}/status`, {
                             method: 'POST',
                             headers: { 'Content-Type': 'application/json', "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` },
                             body: JSON.stringify({ para: statusSel.value, motivo: "Alteração via Gerenciamento de Carga", user_id: "sistema" })
                         }).then(async (res) => {
                             if (!res.ok) {
                                 let detail = "Erro ao alterar status do pedido.";
                                 try { const d = await res.json(); detail = d.detail || detail; } catch(_){}
                                 return { ok: false, pedido: numeroPedido, detail };
                             }
                             return { ok: true };
                         })
                     );
                }

                if (id && id !== "null" && id !== "undefined" && id.trim() !== "") {
                    const ordem = row.querySelector('.in-ordem') ? row.querySelector('.in-ordem').value : null;
                    const obs = row.querySelector('.in-obs') ? row.querySelector('.in-obs').value : null;
                    const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
                    const endpoint = isRet 
                        ? `${API_BASE}/api/retiradas/pedidos/${id}`
                        : `${API_BASE}/api/relatorios/cargas/pedidos/${id}`;
                    
                    const payload = { observacoes: obs };
                    if (!isRet) {
                        payload.ordem_carregamento = parseInt(ordem) || null;
                    }
                        
                    ordemPromises.push(fetch(endpoint, {
                        method: 'PUT',
                        headers: {
                            'Content-Type': 'application/json',
                            "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}`
                        },
                        body: JSON.stringify(payload)
                    }).then(async res => {
                        if (!res.ok) throw new Error("Erro ao salvar ordem/observações");
                        return res;
                    }).catch(e => {
                        console.error(e);
                        return { ok: false, error: e };
                    }));
                }
            });

            // Processar alterações de status e verificar erros
            if (statusPromises.length > 0) {
                const results = await Promise.all(statusPromises);
                const errors = results.filter(r => r && r.ok === false);
                if (errors.length > 0) {
                    const msgs = errors.map(e => `• Pedido ${e.pedido}: ${e.detail}`).join('<br>');
                    showPremiumAlert(`Não foi possível faturar os seguintes pedidos:<br><br>${msgs}`, "warning");
                    if(btnRef) { btnRef.textContent = "Erro ao Salvar"; setTimeout(() => { btnRef.textContent = "Salvar Tela"; }, 3000); }
                    // Salva ordem mesmo assim
                    if (ordemPromises.length > 0) await Promise.allSettled(ordemPromises);
                    return;
                }
            }

            if (ordemPromises.length > 0) {
                await Promise.allSettled(ordemPromises);
            }

            if(btnRef) {
                btnRef.textContent = "Salvo!";
                setTimeout(() => { btnRef.textContent = "Salvar Tela"; }, 2000);
            }
        };

        const btnSaveItems = document.getElementById('btn-save-carga-items');
        if (btnSaveItems) {
            if (window.activeRelatorio !== "formacao" && window.activeRelatorio !== "retiradas") {
                btnSaveItems.style.display = "none";
            } else {
                btnSaveItems.style.display = "inline-block";
                const oldBtnItems = btnSaveItems;
                const newBtnItems = oldBtnItems.cloneNode(true);
                oldBtnItems.parentNode.replaceChild(newBtnItems, oldBtnItems);
                
                newBtnItems.addEventListener('click', async () => {
                    newBtnItems.textContent = "Salvando...";
                    await saveItemsLogic(newBtnItems);
                    carregarPedidosDaCargaAtiva();
                });
            }
        }

        // Botão Confirmar Entrega — visível nos modos romaneio e formacao
        const btnConfirmarEntrega = document.getElementById('btn-confirmar-entrega');
        if (btnConfirmarEntrega) {
            const isRetTab = activeRelatorio === 'retiradas';
            if (activeRelatorio === 'romaneio' || activeRelatorio === 'formacao' || isRetTab) {
                btnConfirmarEntrega.style.display = 'inline-block';
                btnConfirmarEntrega.textContent = isRetTab ? '✅ Confirmar Retirada' : '✅ Confirmar Entrega';
                const oldBtn = btnConfirmarEntrega;
                const newBtn = oldBtn.cloneNode(true);
                oldBtn.parentNode.replaceChild(newBtn, oldBtn);
                newBtn.disabled = false;
                newBtn.className = 'os-btn os-btn-primary';

                newBtn.addEventListener('click', async () => {
                    const labelConf = isRetTab ? 'retirada' : 'carga';
                    const actionLabel = isRetTab ? 'retirada' : 'entrega';
                    if (!confirm(`Confirmar a ${actionLabel} de TODOS os pedidos desta ${labelConf}? Esta ação irá alterar o status de todos os pedidos para "Faturado Supra" e mover a ${labelConf} para o Histórico.`)) return;

                    const originalText = newBtn.innerHTML;
                    newBtn.innerHTML = '⏳ Processando...';
                    newBtn.disabled = true;

                    try {
                        const endpointConfirm = isRetTab 
                            ? `${API_BASE}/api/retiradas/${idCarga}/confirmar` 
                            : `${API_BASE}/api/relatorios/cargas/${idCarga}/confirmar-entrega`;
                        const resp = await fetch(endpointConfirm, {
                            method: 'POST',
                            headers: { 'Authorization': `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
                        });

                        if (resp.ok) {
                            newBtn.innerHTML = '✅ Concluído!';
                            newBtn.style.background = '#15803d';
                            setTimeout(() => {
                                // Volta para listagem
                                renderRelatorioView(activeRelatorio);
                            }, 1500);
                        } else {
                            const errData = await resp.json().catch(() => ({}));
                            const msg = errData.detail || 'Erro ao confirmar entrega.';
                            showPremiumAlert(msg, 'warning');
                            newBtn.innerHTML = originalText;
                            newBtn.disabled = false;
                        }
                    } catch (e) {
                        alert('Erro de conexão: ' + e.message);
                        newBtn.innerHTML = originalText;
                        newBtn.disabled = false;
                    }
                });
            } else {
                btnConfirmarEntrega.style.display = 'none';
            }
        }

        if (document.getElementById('btn-save-carga-header') && window.activeRelatorio !== 'resumo') {
            document.getElementById('btn-save-carga-header').addEventListener('click', async () => {
                const dtEl = document.getElementById('in-header-data');
                const trEl = document.getElementById('sel-header-transporte');
                const obsEl = document.getElementById('in-header-observacao');
                const dt = dtEl ? dtEl.value : null;
                const tr = trEl ? trEl.value : null;
                const obs = obsEl ? obsEl.value : null;

                const btn = document.getElementById('btn-save-carga-header');
                btn.textContent = "Salvando...";

                let ok = true;
                if (dtEl) {
                    const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
                    const payload = isRet 
                        ? { data_retirada: dt || null }
                        : { data_carregamento: dt || null };
                    if (trEl && !isRet) {
                        payload.id_transporte = parseInt(tr) || null;
                    }
                    if (obsEl && !isRet) {
                        payload.observacao = obs;
                    }

                    const endpointHeaderPut = isRet
                        ? `${API_BASE}/api/retiradas/${idCarga}`
                        : `${API_BASE}/api/relatorios/cargas/${idCarga}`;

                    const updateResp = await fetch(endpointHeaderPut, {
                        method: 'PUT',
                        headers: {
                            'Content-Type': 'application/json',
                            "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}`
                        },
                        body: JSON.stringify(payload)
                    });
                    
                    if (!updateResp.ok) {
                        try {
                            const errData = await updateResp.json();
                            alert(errData.detail || "Erro ao salvar cabeçalho");
                        } catch(e) {
                            alert("Erro ao salvar cabeçalho");
                        }
                        ok = false;
                    }
                }

                if (ok) {
                    await saveItemsLogic(null);
                    btn.textContent = "Salvo!";
                    setTimeout(() => { btn.textContent = "Salvar Tela"; }, 2000);
                } else {
                    btn.textContent = "Erro!";
                    setTimeout(() => { btn.textContent = "Salvar Tela"; }, 2000);
                }
            });
        }

    } catch (e) {
        console.error(e);
        uiActiveHeader.textContent = "Gerenciando Carga: " + numCarga;
    }

    document.getElementById('btn-voltar-listagem').onclick = () => renderRelatorioView(activeRelatorio);

    const btnBusca = document.getElementById('btn-buscar-pedidos');
    const descSpan = document.querySelector('.relatorio-desc-view');
    
    if (activeRelatorio === "resumo" || activeRelatorio === "romaneio" || activeRelatorio === "historico" || activeRelatorio === "historico-retiradas" || window.cargaAtivaReadOnly) {
        btnBusca.style.display = 'none';
        if (descSpan) descSpan.style.display = 'none';
        
        if (activeRelatorio === "resumo") {
            await carregarResumoProdutosDaCargaAtiva();
        } else {
            await carregarPedidosDaCargaAtiva();
        }
    } else {
        btnBusca.style.display = 'inline-block';
        if (descSpan) descSpan.style.display = 'inline-block';
        btnBusca.onclick = () => abrirModalBuscaPedidos();
        await carregarPedidosDaCargaAtiva();
    }
}

async function carregarPedidosDaCargaAtiva() {
    const tbodyPedidos = document.getElementById('tbody-pedidos-carga');
    const emptyPedidos = document.getElementById('empty-carga-pedidos');
    const tableWrap = tbodyPedidos.closest('.os-table-wrap');
    const theadTable = tableWrap.querySelector('table thead');
    const tableEl = tableWrap.querySelector('table');

    tbodyPedidos.innerHTML = `<tr><td colspan="${activeRelatorio === 'resumo' ? 6 : 9}" style="text-align:center;">Carregando pedidos...</td></tr>`;
    
    try {
        const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
        const urlFetchDet = isRet
            ? `${API_BASE}/api/retiradas/${cargaEmGerenciamento}/pedidos-detalhes`
            : `${API_BASE}/api/relatorios/cargas/${cargaEmGerenciamento}/pedidos-detalhes`;
        const resp = await fetch(urlFetchDet, {
            headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
        });
        let ped = await resp.json();

        // Filtrar sugeridos ignorados
        if (window.sugeridosIgnorados && window.sugeridosIgnorados.length > 0) {
            ped = ped.filter(p => {
                const isSugerido = p.id_carga_pedido === null || p.id_carga_pedido === undefined;
                if (isSugerido && window.sugeridosIgnorados.includes(String(p.numero_pedido))) {
                    return false;
                }
                return true;
            });
        }

        // No relatório de romaneio de entrega, formação de carga e histórico, classificar a ordem do maior para o menor (sem ordem / 0 por último)
        if (window.activeRelatorio === "romaneio" || window.activeRelatorio === "formacao" || window.activeRelatorio === "historico") {
            ped.sort((a, b) => {
                const rawA = Number(a.ordem_carregamento);
                const rawB = Number(b.ordem_carregamento);
                const valA = (a.ordem_carregamento !== null && a.ordem_carregamento !== undefined && a.ordem_carregamento !== '' && !isNaN(rawA) && rawA > 0) ? rawA : -Infinity;
                const valB = (b.ordem_carregamento !== null && b.ordem_carregamento !== undefined && b.ordem_carregamento !== '' && !isNaN(rawB) && rawB > 0) ? rawB : -Infinity;
                if (valA !== valB) {
                    return valB - valA; // Do maior para o menor
                }
                return (Number(b.id_pedido) || 0) - (Number(a.id_pedido) || 0);
            });
        }

        // Mapeamento de ordem para Formação de Carga: Carregamento (maior -> menor) e Entrega (menor -> maior)
        const validOrdersAsc = Array.from(new Set(
            ped.map(p => Number(p.ordem_carregamento)).filter(v => !isNaN(v) && v > 0)
        )).sort((a, b) => a - b);
        const validOrdersDesc = [...validOrdersAsc].reverse();
        const entregaOrderMap = {};
        validOrdersDesc.forEach((valDesc, idx) => {
            entregaOrderMap[valDesc] = validOrdersAsc[idx];
        });

        // Calcular totais para os cabeçalhos
        const totalLiq = ped.reduce((sum, p) => sum + (parseFloat(p.peso_total) || 0), 0);
        const totalLiqStr = totalLiq.toLocaleString('pt-BR', {minimumFractionDigits: 0, maximumFractionDigits: 0});

        // Cabeçalho dinâmico baseado no tipo de relatório
        if (window.activeRelatorio === "formacao" || window.activeRelatorio === "retiradas") {
            const isFormacao = window.activeRelatorio === "formacao";
            const labelCol = window.activeRelatorio === "retiradas" ? "Retirada" : "Carga";
            tableEl.style.tableLayout = "auto";
            tableEl.style.minWidth = isFormacao ? "1500px" : "1400px";
            theadTable.innerHTML = `
                <tr>
                    ${isFormacao ? `
                        <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap; width: 85px; text-align: center;">Carregamento</th>
                        <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap; width: 65px; text-align: center;">Entrega</th>
                    ` : ''}
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap; width: 60px;">${labelCol}</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap; width: 60px;">Pedido</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap; width: 85px; color: #1e40af; text-align: right;">
                        Peso Líq. Acum<br>
                        <span style="font-size: 11px; font-weight: 800; background: #dbeafe; padding: 2px 4px; border-radius: 4px; display: block; margin-top: 4px;">${totalLiqStr} kg</span>
                    </th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap; width: 50px;">Cód.</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap;">Cliente</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap;">Nome Fantasia</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap;">Município</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap;">Rota G.</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap;">Rota A.</th>
                    <th style="font-size: 11px; padding: 12px 4px; white-space: nowrap;">
                        Status<br>
                        <select id="sel-mass-status" class="os-input os-input-sm" style="font-size: 9px; padding: 2px; height: 22px; margin-top: 4px;">
                            <option value="">Alterar Todos...</option>
                        </select>
                    </th>
                    <th style="font-size: 11px; text-align: center; padding: 12px 4px;">&nbsp;</th>
                </tr>
            `;
        } else if (window.activeRelatorio === "romaneio" || window.activeRelatorio === "historico" || window.activeRelatorio === "historico-retiradas") {
            tableEl.style.tableLayout = "auto";
            tableEl.style.minWidth = "980px";
            theadTable.innerHTML = `
                <tr>
                    <th style="font-size: 11px; white-space: nowrap;">Nº Pedido</th>
                    <th style="font-size: 11px; white-space: nowrap;">Cód.<br>Cliente</th>
                    <th style="font-size: 11px;">Cliente</th>
                    <th style="font-size: 11px;">Nome Fantasia</th>
                    <th style="font-size: 11px; white-space: nowrap;">Município</th>
                    <th style="width: 85px; font-size: 11px; white-space: nowrap; text-align: center;">Carregamento</th>
                    <th style="width: 65px; font-size: 11px; white-space: nowrap; text-align: center;">Entrega</th>
                    <th style="font-size: 11px; color: #1e40af; text-align: right; width: 90px; white-space: normal;">
                        Peso Líq.<br>Acum
                        <span style="font-size: 11px; font-weight: 800; background: #dbeafe; padding: 2px 4px; border-radius: 4px; display: block; margin-top: 4px;">${totalLiqStr} kg</span>
                    </th>
                    <th style="font-size: 11px;">Status</th>
                    <th style="font-size: 11px; width: 55px; white-space: nowrap;">Ações</th>
                </tr>
            `;
        } else {
            theadTable.innerHTML = `
                <tr>
                    <th>Ordem</th>
                    <th>Nº Pedido</th>
                    <th>Cliente</th>
                    <th>Cidade</th>
                    <th>Peso Kg</th>
                    <th>Observações</th>
                    <th>Ações</th>
                </tr>
            `;
        }

        // Atualizar Filial com o Fornecedor/Filial dos pedidos da carga
        if (ped.length > 0) {
            const elFilial = document.getElementById('in-header-filial');
            if (elFilial) {
                const filiaisSet = new Set();
                ped.forEach(p => {
                    const f = p.fornecedor || p.filial;
                    if (f && String(f).trim()) filiaisSet.add(String(f).trim());
                });
                elFilial.value = filiaisSet.size > 0 ? Array.from(filiaisSet).join(' / ') : (ped[0].fornecedor || "DISPET DISTRIBUIDORA");
            }
        }

        // Também precisamos da data da carga para exibir na coluna "Data"
        const urlFetchCarga = isRet
            ? `${API_BASE}/api/retiradas/${cargaEmGerenciamento}`
            : `${API_BASE}/api/relatorios/cargas/${cargaEmGerenciamento}`;
        const respCarga = await fetch(urlFetchCarga, {
            headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
        });
        const cargaInfo = await respCarga.json();
        const dtCarga = isRet ? cargaInfo.data_retirada : cargaInfo.data_carregamento;
        const dispDataCarga = dtCarga ? new Date(dtCarga).toLocaleDateString('pt-BR') : "-";

        if (ped.length === 0) {
            tbodyPedidos.innerHTML = '';
            emptyPedidos.style.display = 'block';
            return;
        }

        emptyPedidos.style.display = 'none';
        let h = "";
        ped.forEach(p => {
            const peso = (parseFloat(p.peso_total) || 0).toLocaleString('pt-BR', {minimumFractionDigits: 0, maximumFractionDigits: 0});

            let statusOptionsHtml = "";
            (window.relatoriosStatusList || []).forEach(s => {
                 const codigo = s.codigo || s.code || s.id || s;
                 const rotulo = s.rotulo || s.label || s.nome || codigo;
                 const selected = (String(codigo) === String(p.status_codigo || p.status) || String(rotulo) === String(p.status_codigo || p.status)) ? 'selected' : '';
                 statusOptionsHtml += `<option value="${codigo}" ${selected}>${rotulo}</option>`;
            });

            if (window.activeRelatorio === "formacao" || window.activeRelatorio === "retiradas") {
                const isSugerido = p.id_carga_pedido === null || p.id_carga_pedido === undefined;
                const badgeSugerido = (window.activeRelatorio === "retiradas" && isSugerido) ? '<span style="font-size: 9px; font-weight: bold; background: #e0f2fe; color: #0369a1; padding: 2px 4px; border-radius: 4px; display: block; margin-top: 4px; text-align: center; width: fit-content; margin-left: auto; margin-right: auto;">Sugerido</span>' : '';
                
                let rowStyle = "";
                let statusRetBadge = "";
                if (window.activeRelatorio === "retiradas") {
                    const temInfos = p.retirada_tipo && p.retirada_tipo.trim() !== "";
                    if (temInfos) {
                        rowStyle = 'style="background-color: #f0fdf4;"'; // Verde bem clarinho premium
                        statusRetBadge = '<span style="font-size: 9px; font-weight: bold; background: #dcfce7; color: #15803d; padding: 2px 4px; border-radius: 4px; display: block; margin-top: 4px; text-align: center; width: fit-content; margin-left: auto; margin-right: auto;">✓ Configurado</span>';
                    } else {
                        rowStyle = 'style="background-color: #fffbeb;"'; // Amarelo bem clarinho premium
                        statusRetBadge = '<span style="font-size: 9px; font-weight: bold; background: #fef3c7; color: #b45309; padding: 2px 4px; border-radius: 4px; display: block; margin-top: 4px; text-align: center; width: fit-content; margin-left: auto; margin-right: auto;">⚠️ Não Configurado</span>';
                    }
                }

                let btnsAcao = "";
                if (window.activeRelatorio === "retiradas") {
                    btnsAcao = `<button class="os-btn os-btn-sm os-btn-primary btn-configurar-retirada-pedido" data-id="${p.id_carga_pedido || ''}" data-numero-pedido="${p.numero_pedido}" data-codigo-cliente="${p.codigo_cliente}" data-nome-cliente="${p.cliente_nome}" data-tipo="${p.retirada_tipo || ''}" data-terceiro="${p.retirada_nome_terceiro || ''}" data-modelo="${p.retirada_veiculo_modelo || ''}" data-placa="${p.retirada_veiculo_placa || ''}" data-horario="${p.retirada_horario || ''}" data-observacoes="${p.observacoes || ''}" style="margin-right: 5px; padding: 4px 8px; font-size: 11px;" ${window.cargaAtivaReadOnly ? 'disabled' : ''} title="Configurar Retirada">⚙️ Retirada</button>`;
                }
                
                if (!window.cargaAtivaReadOnly) {
                    if (isSugerido) {
                        btnsAcao += `<button class="os-btn os-btn-sm os-btn-danger btn-remover-pedido-sugerido" data-numero-pedido="${p.numero_pedido}" title="Remover">&times;</button>`;
                    } else {
                        btnsAcao += `<button class="os-btn os-btn-sm os-btn-danger btn-remover-pedido-carga" data-id="${p.id_carga_pedido}" title="Remover">&times;</button>`;
                    }
                }

                const isFormacaoRow = window.activeRelatorio === "formacao";
                const ordemNum = Number(p.ordem_carregamento);
                const hasOrdem = p.ordem_carregamento !== null && p.ordem_carregamento !== undefined && p.ordem_carregamento !== '' && !isNaN(ordemNum) && ordemNum > 0;
                const carregDisp = hasOrdem ? ordemNum : '-';
                const entregaDisp = hasOrdem ? (entregaOrderMap[ordemNum] ?? '-') : '-';

                h += `
                    <tr ${rowStyle}>
                        ${isFormacaoRow ? `
                            <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap; text-align: center; font-weight: 700; color: #1e40af;">${carregDisp}</td>
                            <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap; text-align: center; font-weight: 700; color: #0f766e;">${entregaDisp}</td>
                        ` : ''}
                        <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap; width: 60px;">${window.numCargaAtiva || ''}</td>
                        <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap; width: 60px;">
                            <strong>${p.numero_pedido}</strong>
                            ${badgeSugerido}
                            ${statusRetBadge}
                        </td>
                        <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap; width: 65px; text-align: right;">${peso} kg</td>
                        <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap; width: 50px;">${p.codigo_cliente || '-'}</td>
                        <td style="font-size: 12px; padding: 12px 4px; min-width: 200px;">${p.cliente_nome || '-'}</td>
                        <td style="font-size: 12px; padding: 12px 4px; min-width: 150px;">${p.nome_fantasia || '-'}</td>
                        <td style="font-size: 12px; padding: 12px 4px;">${p.municipio || '-'}</td>
                        <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap;">${p.rota_principal || '-'}</td>
                        <td style="font-size: 12px; padding: 12px 4px; white-space: nowrap;">${p.rota_aproximacao || '-'}</td>
                        <td style="padding: 12px 4px;">
                            <select class="os-input os-input-sm in-status" data-numero-pedido="${p.numero_pedido}" data-id-pedido="${p.id_pedido}" data-original="${p.status_codigo || p.status}" style="font-size: 10px; padding: 4px; height: 26px; width: 100%;" ${window.cargaAtivaReadOnly ? 'disabled' : ''}>
                                ${statusOptionsHtml}
                            </select>
                        </td>
                        <td style="white-space: nowrap; padding: 12px 4px; text-align: center;">
                            ${btnsAcao}
                        </td>
                    </tr>
                `;
            } else if (activeRelatorio === "romaneio" || activeRelatorio === "historico" || activeRelatorio === "historico-retiradas") {
                const badgeStatus = (p.status_codigo === "CANCELADO") ? '<span style="color: red; font-size: 10px;">Cancelado</span>' : '<span style="color: green; font-size: 10px;">Faturado</span>';
                const ordemNumRom = Number(p.ordem_carregamento);
                const hasOrdemRom = p.ordem_carregamento !== null && p.ordem_carregamento !== undefined && p.ordem_carregamento !== '' && !isNaN(ordemNumRom) && ordemNumRom > 0;
                const entregaDispRom = hasOrdemRom ? (entregaOrderMap[ordemNumRom] ?? '-') : '-';
                h += `
                    <tr>
                        <td style="font-size: 12px;"><strong>${p.numero_pedido || '-'}</strong></td>
                        <td style="font-size: 12px;">${p.codigo_cliente || '-'}</td>
                        <td style="font-size: 12px;">${p.cliente_nome || '-'}</td>
                        <td style="font-size: 12px;">${p.nome_fantasia || '-'}</td>
                        <td style="font-size: 12px;">${p.municipio || '-'}</td>
                        <td style="vertical-align: top; text-align: center;"><input type="number" class="os-input os-input-sm in-ordem" value="${hasOrdemRom ? ordemNumRom : ''}" data-id="${p.id_carga_pedido}" style="padding: 2px; font-size: 12px; height: 32px; text-align: center; width: 64px;" ${window.cargaAtivaReadOnly ? 'disabled' : ''}></td>
                        <td style="font-size: 12px; vertical-align: middle; text-align: center; font-weight: 700; color: #0f766e;">${entregaDispRom}</td>
                        <td style="white-space: nowrap; font-size: 12px; vertical-align: top; text-align: right;">${peso} kg</td>
                        <td style="font-size: 12px; vertical-align: middle;">${badgeStatus}</td>
                        <td style="white-space: nowrap; vertical-align: top; padding-top: 4px; text-align: center;">
                            <button onclick="abrirModalDetalhesPedido('${p.id_pedido}')" class="os-btn os-btn-sm os-btn-secondary" title="Ver Produtos do Pedido">Ver</button>
                            ${(!window.cargaAtivaReadOnly) ? `<button class="os-btn os-btn-sm os-btn-danger btn-remover-pedido-carga" data-id="${p.id_carga_pedido}" title="Remover">&times;</button>` : ''}
                        </td>
                    </tr>
                `;
            } else {
                // Caso genérico ou fallbacks
                h += `
                    <tr>
                        <td style="width: 80px;"><input type="number" class="os-input os-input-sm in-ordem" value="${p.ordem_carregamento || ''}" data-id="${p.id_carga_pedido}" ${window.cargaAtivaReadOnly ? 'disabled' : ''}></td>
                        <td><strong>${p.numero_pedido}</strong></td>
                        <td>${p.cliente_nome || '-'}</td>
                        <td>${p.municipio || '-'}</td>
                        <td>${peso}</td>
                        <td><input type="text" class="os-input os-input-sm in-obs" value="${p.observacoes || ''}" data-id="${p.id_carga_pedido}" ${window.cargaAtivaReadOnly ? 'disabled' : ''}></td>
                        <td>
                            ${(!window.cargaAtivaReadOnly) ? `
                                <button class="os-btn os-btn-sm os-btn-primary btn-save-item" data-id="${p.id_carga_pedido}">Salvar</button>
                                <button class="os-btn os-btn-sm os-btn-danger btn-remover-pedido-carga" data-id="${p.id_carga_pedido}">Remover</button>
                            ` : ''}
                        </td>
                    </tr>
                `;
            }
        });
        tbodyPedidos.innerHTML = h;

        // Registrar listeners de configuração de retirada
        document.querySelectorAll('.btn-configurar-retirada-pedido').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const b = e.currentTarget;
                const linkId = b.dataset.id ? parseInt(b.dataset.id) : null;
                const numPed = b.dataset.numeroPedido;
                const codCli = b.dataset.codigoCliente;
                const nomCli = b.dataset.nomeCliente;
                const currentData = {
                    retirada_tipo: b.dataset.tipo,
                    retirada_nome_terceiro: b.dataset.terceiro,
                    retirada_veiculo_modelo: b.dataset.modelo,
                    retirada_veiculo_placa: b.dataset.placa,
                    retirada_horario: b.dataset.horario,
                    observacoes: b.dataset.observacoes
                };
                abrirModalConfigurarRetiradaPedido(linkId, numPed, codCli, nomCli, currentData);
            });
        });

        document.querySelectorAll('.btn-remover-pedido-carga').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
                const labelConf = isRet ? 'retirada' : 'carga';
                if (!confirm(`Remover este pedido da ${labelConf}?`)) return;
                const linkId = e.currentTarget.dataset.id;
                const endpointRemover = isRet
                    ? `${API_BASE}/api/retiradas/pedidos/${linkId}`
                    : `${API_BASE}/api/relatorios/cargas/pedidos/${linkId}`;
                await fetch(endpointRemover, {
                    method: 'DELETE',
                    headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
                });
                carregarPedidosDaCargaAtiva();
            });
        });

        document.querySelectorAll('.btn-remover-pedido-sugerido').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const numPed = e.currentTarget.dataset.numeroPedido;
                if (!confirm(`Remover a sugestão do pedido ${numPed} da tela?`)) return;
                window.sugeridosIgnorados = window.sugeridosIgnorados || [];
                window.sugeridosIgnorados.push(String(numPed));
                carregarPedidosDaCargaAtiva();
            });
        });

        const selMassStatus = document.getElementById('sel-mass-status');
        if (selMassStatus) {
            let opts = '<option value="">Massa...</option>';
            (window.relatoriosStatusList || []).forEach(s => {
                 const codigo = s.codigo || s.code || s.id || s;
                 const rotulo = s.rotulo || s.label || s.nome || codigo;
                 opts += `<option value="${codigo}">${rotulo}</option>`;
             });
            selMassStatus.innerHTML = opts;

            if (window.cargaAtivaReadOnly) {
                selMassStatus.disabled = true;
            } else {
                selMassStatus.disabled = false;
                selMassStatus.addEventListener('change', (e) => {
                    const val = e.target.value;
                    if (!val) return;
                    document.querySelectorAll('.in-status').forEach(sel => {
                        sel.value = val;
                    });
                });
            }
        }
    } catch (e) {
        console.error(e);
        tbodyPedidos.innerHTML = '';
        emptyPedidos.style.display = 'block';
    }
}

async function carregarResumoProdutosDaCargaAtiva() {
    const tbodyPedidos = document.getElementById('tbody-pedidos-carga');
    const emptyPedidos = document.getElementById('empty-carga-pedidos');
    const tableWrap = tbodyPedidos.closest('.os-table-wrap');
    const theadTable = tableWrap.querySelector('table thead');

    tbodyPedidos.innerHTML = '<tr><td colspan="7" style="text-align:center;">Carregando resumo de produtos...</td></tr>';

    try {
        const resp = await fetch(`${API_BASE}/api/relatorios/cargas/${cargaEmGerenciamento}/resumo-produtos`, {
            headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
        });
        
        if (!resp.ok) {
            throw new Error(`Erro do servidor: ${resp.status}`);
        }
        
        const prods = await resp.json();

        // Atualizar Filial dinamicamente com base nas informações dos produtos dos pedidos da carga
        const filiaisSet = new Set();
        if (Array.isArray(prods)) {
            prods.forEach(p => {
                const f = p.filial || p.fornecedor;
                if (f && String(f).trim()) {
                    filiaisSet.add(String(f).trim());
                }
            });
        }
        const elFilial = document.getElementById('in-header-filial');
        if (elFilial) {
            elFilial.value = filiaisSet.size > 0 ? Array.from(filiaisSet).join(' / ') : "DISPET DISTRIBUIDORA";
        }

        // Calcular totais
        const totalLiq = prods.reduce((sum, p) => sum + (parseFloat(p.peso_liquido_total) || 0), 0);
        const totalBruto = prods.reduce((sum, p) => sum + (parseFloat(p.peso_bruto_total) || 0), 0);
        const totalLiqStr = Math.round(totalLiq).toLocaleString('pt-BR');
        const totalBrutoStr = Math.round(totalBruto).toLocaleString('pt-BR');

        // Exibir totais no cabeçalho superior alinhado com "Nº Carga"
        const elTotais = document.getElementById('totais-peso-header');
        if (elTotais) {
            elTotais.style.display = 'flex';
            document.getElementById('span-total-liq-header').textContent = totalLiqStr;
            document.getElementById('span-total-bruto-header').textContent = totalBrutoStr;
        }

        // Nova ordem de colunas: Código | Descrição | Peso EMB. (Peso Líq. UN) | Emb. | Observação | QTD | Estq. Disp | Estq. Ft | P. LÍQ ACUM
        theadTable.innerHTML = `
            <tr>
                <th style="width: 100px;">Código</th>
                <th>Descrição</th>
                <th style="text-align: right; width: 100px;">Peso EMB.</th>
                <th style="width: 80px;">Emb.</th>
                <th>Observação</th>
                <th style="text-align: center; width: 80px;">Qtd</th>
                <th style="text-align: center; width: 80px;">Estq. Disp</th>
                <th style="text-align: center; width: 80px;">Estq. Ft</th>
                <th style="text-align: right; width: 120px;">P. Líq Acum</th>
            </tr>
        `;

        if (!Array.isArray(prods) || prods.length === 0) {
            tbodyPedidos.innerHTML = '';
            emptyPedidos.textContent = "Não há produtos faturados para os pedidos desta carga.";
            emptyPedidos.style.display = 'block';
            if (elTotais) elTotais.style.display = 'none';
            return;
        }

        emptyPedidos.style.display = 'none';
        let h = "";
        prods.forEach(p => {
            const pesoUnit = p.peso_unitario || 0;
            const pesoRow = p.peso_liquido_total || 0;
            const pesoStr = Math.round(pesoUnit).toString();
            const acumStr = Math.round(pesoRow).toString();
            const estqDisp = p.estoque_disponivel || 0;
            const estqFt = p.estoque_futuro || 0;
            
            h += `
                <tr>
                    <td><strong>${p.codigo || '-'}</strong></td>
                    <td>${p.descricao}</td>
                    <td style="text-align: right;">${pesoStr} kg</td>
                    <td>${p.embalagem || '-'}</td>
                    <td></td>
                    <td style="text-align: center;">${p.qtd_total}</td>
                    <td style="text-align: center;">${estqDisp}</td>
                    <td style="text-align: center;">${estqFt}</td>
                    <td style="text-align: right;">${acumStr} kg</td>
                </tr>
            `;
        });
        tbodyPedidos.innerHTML = h;
    } catch (e) {
        console.error(e);
        tbodyPedidos.innerHTML = '';
        emptyPedidos.textContent = "Erro ao carregar o resumo de produtos.";
        emptyPedidos.style.display = 'block';
        const elTotais = document.getElementById('totais-peso-header');
        if (elTotais) elTotais.style.display = 'none';
    }
}

// -----------------------------------------------------
// MODAL BUSCA PEDIDOS (Simplificado)
// -----------------------------------------------------

function abrirModalBuscaPedidos() {
    const modal = document.getElementById('modal-buscar-pedido');
    modal.classList.add('active');
    document.getElementById('modal-buscar-close').onclick = () => modal.classList.remove('active');

    // Inicializa datas
    const dtIniEl = document.getElementById('input-busca-pedido-data-ini');
    const dtFimEl = document.getElementById('input-busca-pedido-data-fim');
    if (dtIniEl && dtFimEl && !dtIniEl.value) {
        const hoje = new Date();
        const inicio = new Date();
        inicio.setDate(hoje.getDate() - 30);
        dtIniEl.value = inicio.toISOString().slice(0, 10);
        dtFimEl.value = hoje.toISOString().slice(0, 10);
    }

    const btnAtualizar = document.getElementById('btn-atualizar-busca-pedidos');
    if (btnAtualizar) btnAtualizar.style.display = 'none';

    // Auto-search on typing
    const txtBox = document.getElementById('input-busca-pedido-livre');
    const boxMun = document.getElementById('input-busca-pedido-municipio');
    const boxRotaP = document.getElementById('input-busca-pedido-rota-p');
    const boxRotaA = document.getElementById('input-busca-pedido-rota-a');
    const inputsBusca = [txtBox, boxMun, boxRotaP, boxRotaA];

    inputsBusca.forEach(box => {
        if (box) {
            box.removeEventListener('input', carregarPedidosParaModal);
            box.addEventListener('input', () => {
                clearTimeout(box.searchTimeout);
                box.searchTimeout = setTimeout(() => carregarPedidosParaModal(), 400);
            });
        }
    });

    // Auto-search on date changes
    if (dtIniEl) {
        dtIniEl.removeEventListener('change', carregarPedidosParaModal);
        dtIniEl.addEventListener('change', carregarPedidosParaModal);
    }
    if (dtFimEl) {
        dtFimEl.removeEventListener('change', carregarPedidosParaModal);
        dtFimEl.addEventListener('change', carregarPedidosParaModal);
    }

    // Clear Filters Button Action
    const btnLimpar = document.getElementById('btn-limpar-busca-pedidos');
    if (btnLimpar) {
        btnLimpar.addEventListener('click', () => {
             const dtIniEl = document.getElementById('input-busca-pedido-data-ini');
             const dtFimEl = document.getElementById('input-busca-pedido-data-fim');
             const txtBox = document.getElementById('input-busca-pedido-livre');

             if (dtIniEl && dtFimEl) {
                 const hoje = new Date();
                 const inicio = new Date();
                 inicio.setDate(hoje.getDate() - 30);
                 dtIniEl.value = inicio.toISOString().slice(0, 10);
                 dtFimEl.value = hoje.toISOString().slice(0, 10);
             }
             if (txtBox) txtBox.value = "";
             const boxMun = document.getElementById('input-busca-pedido-municipio');
             const boxRotaP = document.getElementById('input-busca-pedido-rota-p');
             const boxRotaA = document.getElementById('input-busca-pedido-rota-a');
             if (boxMun) boxMun.value = "";
             if (boxRotaP) boxRotaP.value = "";
             if (boxRotaA) boxRotaA.value = "";
             
             carregarPedidosParaModal();
        });
    }

    // Evento para "Selecionar Todos"
    const chkSelectAll = document.getElementById('chk-select-all-pedidos');
    if (chkSelectAll) {
        chkSelectAll.removeEventListener('change', toggleSelectAllPedidos);
        chkSelectAll.addEventListener('change', toggleSelectAllPedidos);
    }

    carregarPedidosParaModal();

    function toggleSelectAllPedidos(e) {
        const checkboxes = document.querySelectorAll('.chk-pedido-item');
        checkboxes.forEach(chk => chk.checked = e.target.checked);
    }
    document.getElementById('btn-vincular-selecionados').onclick = async () => {
        const checked = document.querySelectorAll('.chk-pedido-item:checked');
        if (checked.length === 0) {
            alert('Por favor, selecione ao menos um pedido para vincular à carga.');
            return;
        }
        
        const isRet = activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas';
        const endpointVinc = isRet 
            ? `${API_BASE}/api/retiradas/${cargaEmGerenciamento}/pedidos`
            : `${API_BASE}/api/relatorios/cargas/${cargaEmGerenciamento}/pedidos`;
        for (const chk of checked) {
            try {
                const resp = await fetch(endpointVinc, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}`
                    },
                    body: JSON.stringify({ numero_pedido: chk.value, ordem_carregamento: 0 })
                });
                
                if (!resp.ok) {
                    const err = await resp.json();
                    alert(`Não foi possível vincular o pedido ${chk.value}: ` + (err.detail || 'Erro desconhecido.'));
                }
            } catch (e) {
                console.error("Erro na requisição:", e);
                alert(`Erro de rede ao vincular o pedido ${chk.value}.`);
            }
        }
        modal.classList.remove('active');
        carregarPedidosDaCargaAtiva();
    };
}

function carregarPedidosParaModal() {
    const tbodyRes = document.getElementById('tbody-resultado-busca');
    tbodyRes.innerHTML = '<tr><td colspan="7" style="text-align: center;">Carregando pedidos ativos...</td></tr>';

    const dtIniEl = document.getElementById('input-busca-pedido-data-ini');
    const dtFimEl = document.getElementById('input-busca-pedido-data-fim');
    const txtBox = document.getElementById('input-busca-pedido-livre');

    const dtIni = dtIniEl ? dtIniEl.value : null;
    const dtFim = dtFimEl ? dtFimEl.value : null;
    const txt = txtBox ? txtBox.value.trim() : "";
    
    const municipio = document.getElementById('input-busca-pedido-municipio')?.value.trim() || "";
    const rotaP = document.getElementById('input-busca-pedido-rota-p')?.value.trim() || "";
    const rotaA = document.getElementById('input-busca-pedido-rota-a')?.value.trim() || "";

    const mod = activeRelatorio === 'retiradas' ? 'RETIRADA' : 'ENTREGA';
    let url = `${API_BASE}/api/pedidos?exclude_status=FATURADO,FATURADO SUPRA,CANCELADO&pageSize=100&modalidade=${mod}&sem_carga=true`;
    if (dtIni) url += `&from=${dtIni}`;
    if (dtFim) url += `&to=${dtFim}`;
    if (txt) url += `&cliente=${encodeURIComponent(txt)}`;
    if (municipio) url += `&municipio=${encodeURIComponent(municipio)}`;
    if (rotaP) url += `&rota_principal=${encodeURIComponent(rotaP)}`;
    if (rotaA) url += `&rota_aproximacao=${encodeURIComponent(rotaA)}`;

    fetch(url, {
        headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
    })
        .then(r => r.json())
        .then(json => {
            const res = json.data || [];
            let html = "";
            res.forEach(p => {
                const modalidade = p.modalidade || (p.usar_valor_com_frete === false ? "RETIRADA" : "ENTREGA");
                html += `
                <tr>
                    <td style="padding: 6px;"><input type="checkbox" class="chk-pedido-item" value="${p.numero_pedido}"></td>
                    <td style="font-size: 11px; padding: 6px;"><strong>${p.numero_pedido}</strong></td>
                    <td style="font-size: 11px; padding: 6px;">${p.cliente_nome}</td>
                    <td style="font-size: 11px; padding: 6px;"><span class="badge-alert" style="color:#374151; background:#e5e7eb; border-color:#d1d5db; font-size: 10px;">${modalidade}</span></td>
                    <td style="font-size: 11px; padding: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px;">${p.municipio || '-'}</td>
                    <td style="font-size: 10px; padding: 6px; white-space: nowrap;">${p.status_codigo}</td>
                    <td style="font-size: 11px; padding: 6px; white-space: nowrap;">${Math.round(p.peso_total || 0).toString()} kg</td>
                </tr>
            `;
            });
            tbodyRes.innerHTML = html;
        });
}

// -----------------------------------------------------
// BOTÃO EXPORTAR PDF
// -----------------------------------------------------

function doLegacyExport() {
    let endpoint = "";
    let cargaId = "";

    const isListagem = document.getElementById('painel-listagem').style.display !== 'none';

    if (window.activeRelatorio === "captacao") {
        imprimirCaptacao();
        return;
    }

    if (isListagem) {
        const firstChecked = document.querySelector('.chk-carga-item:checked');
        if (!firstChecked) {
            const labelMsg = (activeRelatorio === 'retiradas' || activeRelatorio === 'historico-retiradas') ? 'uma retirada' : 'uma carga';
            alert(`Você precisa selecionar ${labelMsg} (marcar o checkbox) para exportar.`);
            return;
        }
        cargaId = firstChecked.value;
    } else {
        if (!cargaEmGerenciamento) {
            alert("Selecione uma carga/retirada ou entre em um relatório.");
            return;
        }
        cargaId = cargaEmGerenciamento;
    }

    const isRetTab = window.activeRelatorio === "retiradas" || window.activeRelatorio === "historico-retiradas";
    if (window.activeRelatorio === "formacao") endpoint = `${API_BASE}/api/relatorios/carga/${cargaId}/pdf`;
    else if (window.activeRelatorio === "romaneio" || isRetTab) {
        endpoint = isRetTab 
            ? `${API_BASE}/api/retiradas/romaneio/${cargaId}/pdf`
            : `${API_BASE}/api/relatorios/romaneio/${cargaId}/pdf`;
    }
    else if (window.activeRelatorio === "resumo") endpoint = `${API_BASE}/api/relatorios/resumo-produtos/${cargaId}/pdf`;

    if (endpoint) {
        const token = window.Auth ? window.Auth.getToken() : '';
        window.open(`${endpoint}?token=${token}`, '_blank');
    }
}

function exportTableToCSV(filename) {
    const csv = [];
    const rows = document.querySelectorAll("table.os-table tr");
    
    for (let i = 0; i < rows.length; i++) {
        // Ignorar linha de filtros
        if (rows[i].classList.contains('filtros-captacao')) continue;

        let row = [], cols = rows[i].querySelectorAll("td, th");
        for (let j = 0; j < cols.length; j++) {
            // Remove espaços e quebras
            let data = cols[j].innerText.replace(/(\r\n|\n|\r)/gm, " ").trim();
            // Escapar aspas
            data = data.replace(/"/g, '""');
            row.push('"' + data + '"');
        }
        csv.push(row.join(";"));
    }

    const csvFile = new Blob(["\\uFEFF" + csv.join("\\n")], { type: "text/csv;charset=utf-8;" });
    const downloadLink = document.createElement("a");
    downloadLink.download = filename;
    downloadLink.href = window.URL.createObjectURL(csvFile);
    downloadLink.style.display = "none";
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
}

// -----------------------------------------------------
// IMPRIMIR RELATÓRIO CAPTAÇÃO
// -----------------------------------------------------

function imprimirCaptacao() {
    let dados = window.dadosCaptacao || [];
    const f = window.filtrosCaptacao;
    if (f.geral) dados = dados.filter(d => (d.rota_geral || "").toLowerCase().includes(f.geral));
    if (f.aprox) dados = dados.filter(d => (d.rota_aproximacao || "").toLowerCase().includes(f.aprox));
    if (f.vendedor) dados = dados.filter(d => (d.vendedor || "").toLowerCase().includes(f.vendedor));
    if (f.municipio) dados = dados.filter(d => (d.municipio || "").toLowerCase().includes(f.municipio));
    if (f.cliente) {
        dados = dados.filter(d => 
            (d.cliente || "").toLowerCase().includes(f.cliente) || 
            (d.codigo_cliente || "").toString().toLowerCase().includes(f.cliente)
        );
    }

    if (window.ordemCaptacao && window.ordemCaptacao.col) {
        const col = window.ordemCaptacao.col;
        dados.sort((a, b) => {
            let va = a[col] || "";
            let vb = b[col] || "";
            
            if (col === 'periodo_em_dias' || col === 'dias_sem_comprar') {
                va = parseInt(va) || 0;
                vb = parseInt(vb) || 0;
            } else if (col === 'data_ultima_compra' || col === 'data_previsao_proxima') {
                const pA = (typeof va === 'string' && va.includes('/')) ? va.split('/') : [];
                const pB = (typeof vb === 'string' && vb.includes('/')) ? vb.split('/') : [];
                va = pA.length === 3 ? new Date(+pA[2], pA[1]-1, +pA[0]).getTime() : 0;
                vb = pB.length === 3 ? new Date(+pB[2], pB[1]-1, +pB[0]).getTime() : 0;
            } else {
                va = va.toString().toLowerCase();
                vb = vb.toString().toLowerCase();
            }

            if (va < vb) return window.ordemCaptacao.desc ? 1 : -1;
            if (va > vb) return window.ordemCaptacao.desc ? -1 : 1;
            return 0;
        });
    }

    let agrupado = {};
    dados.forEach(d => {
        let key = `${d.rota_geral || 'S/ Rota Geral'}|${d.rota_aproximacao || 'S/ Rota Aprox'}`;
        if (!agrupado[key]) agrupado[key] = [];
        agrupado[key].push(d);
    });

    let chaves = Object.keys(agrupado).sort(); 

    let html = `
    <style>
        @media print {
            body * { visibility: hidden; }
            #print-area, #print-area * { visibility: visible; }
            #print-area { position: absolute; left: 0; top: 0; width: 100%; }
        }
        .print-header { font-family: 'Inter', sans-serif; text-align: center; margin-bottom: 20px; }
        .print-group { font-family: 'Inter', sans-serif; font-size: 13px; font-weight: 600; margin-top: 25px; margin-bottom: 10px; background: #f1f5f9; padding: 8px 12px; border-left: 4px solid #3b82f6; border-radius: 4px; }
        .print-table { width: 100%; border-collapse: collapse; font-family: 'Inter', sans-serif; font-size: 10px; margin-bottom: 20px; }
        .print-table th, .print-table td { border-bottom: 1px solid #e2e8f0; padding: 6px 4px; text-align: left; }
        .print-table th { color: #475569; font-weight: 600; text-transform: uppercase; font-size: 9px; }
        .print-table tbody tr:nth-child(even) { background: #f8fafc; }
    </style>
    <div class="print-header">
        <h2 style="margin:0 0 5px 0; font-size: 18px; color: #1e293b;">Relatório de Captação</h2>
        <p style="margin:0; font-size: 11px; color: #64748b;">Exportado em: ${new Date().toLocaleString('pt-BR')}</p>
    </div>
    `;

    chaves.forEach(k => {
        let [rGeral, rAprox] = k.split('|');
        html += `<div class="print-group">Rota Geral: ${rGeral} &nbsp;&mdash;&nbsp; Rota Aprox: ${rAprox}</div>`;
        html += `
        <table class="print-table">
            <thead>
                <tr>
                    <th style="width: 50px;">Cód</th>
                    <th style="width: 25%;">Cliente</th>
                    <th style="width: 20%;">Nome Fantasia</th>
                    <th style="width: 15%;">Vendedor</th>
                    <th style="width: 70px;">Última Compra</th>
                    <th style="width: 55px; text-align: center;">Dias</th>
                    <th style="width: 80px;">Previsão</th>
                </tr>
            </thead>
            <tbody>
        `;
        agrupado[k].forEach(d => {
            html += `
                <tr>
                    <td><strong>${d.codigo_cliente || '-'}</strong></td>
                    <td>${d.cliente || '-'}</td>
                    <td>${d.nome_fantasia || '-'}</td>
                    <td>${d.vendedor || '-'}</td>
                    <td>${d.data_ultima_compra || '-'}</td>
                    <td style="text-align: center;">${d.periodo_em_dias || '-'}</td>
                    <td><strong>${d.data_previsao_proxima || '-'}</strong></td>
                </tr>
            `;
        });
        html += `</tbody></table>`;
    });

    if (dados.length === 0) {
        html += `<p style="text-align:center; font-family:'Inter', sans-serif; font-size: 12px; margin-top:30px;">Nenhum cliente atende aos filtros atuais para impressão.</p>`;
    }

    let printContainer = document.getElementById('print-area');
    if (!printContainer) {
        printContainer = document.createElement('div');
        printContainer.id = 'print-area';
        document.body.appendChild(printContainer);
    }
    printContainer.innerHTML = html;

    window.print();
    
    setTimeout(() => {
        printContainer.innerHTML = '';
    }, 2000);
}

// -----------------------------------------------------
// MODAL DETALHES DO PEDIDO
// -----------------------------------------------------

async function abrirModalDetalhesPedido(idPedido) {
    const modal = document.getElementById('modal-detalhes-pedido');
    const bodyContainer = document.getElementById('body-detalhes-pedido');
    const titleEl = document.getElementById('titulo-detalhes-pedido');
    
    // Abre modal mostrando que está carregando...
    modal.classList.add('active');
    bodyContainer.innerHTML = '<div style="text-align: center; padding: 40px; color: var(--os-text-muted);">Carregando produtos do pedido...</div>';
    titleEl.textContent = `Detalhes do Pedido`;

    try {
        const resp = await fetch(`${API_BASE}/api/pedidos/${idPedido}/resumo`, {
            headers: { "Authorization": `Bearer ${window.Auth ? window.Auth.getToken() : ''}` }
        });
        
        if (!resp.ok) {
            throw new Error(`Erro ao buscar dados do pedido (Status: ${resp.status})`);
        }
        
        const p = await resp.json();
        
        titleEl.textContent = `Itens do Pedido: ${p.id_pedido || idPedido}`;
        
        // Formataçao visual alinhada a theme do modals
        let htmlDetalhes = `
            <!-- Cabeçalho Informativo -->
            <div style="background: var(--os-bg-secondary); padding: 15px; border-radius: 8px; border: 1px solid var(--os-border); margin-bottom: 20px; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; font-size: 13px;">
                <div><span style="color: var(--os-text-secondary); font-weight: 600;">Cliente:</span><br> ${p.cliente || '-'}</div>
                <div><span style="color: var(--os-text-secondary); font-weight: 600;">Filial:</span><br> ${p.fornecedor || 'DISPET DISTRIBUIDORA'}</div>
                <div><span style="color: var(--os-text-secondary); font-weight: 600;">Modalidade:</span><br> ${p.usar_valor_com_frete === false ? 'RETIRADA' : 'ENTREGA'}</div>
                <div><span style="color: var(--os-text-secondary); font-weight: 600;">Tabela de Preço:</span><br> ${p.tabela_preco_nome || '-'}</div>
                <div><span style="color: var(--os-text-secondary); font-weight: 600;">Peso Líq.:</span><br> ${parseFloat((p.peso_liquido_calculado || 0).toFixed(3))} kg</div>
                <div><span style="color: var(--os-text-secondary); font-weight: 600;">Peso Bruto:</span><br> ${parseFloat((p.peso_bruto_calculado || 0).toFixed(3))} kg</div>
                <div style="grid-column: 1 / -1;"><span style="color: var(--os-text-secondary); font-weight: 600;">Observações:</span><br> ${p.observacoes || 'Nenhuma observação.'}</div>
            </div>
            
            <h4 style="margin: 0 0 10px 0; font-size: 15px;">Lista de Produtos</h4>
        `;
        
        if (p.itens && p.itens.length > 0) {
            htmlDetalhes += `
                <div class="os-table-wrap">
                    <table class="os-table" style="font-size: 12px;">
                        <thead>
                            <tr>
                                <th>Código</th>
                                <th>Produto</th>
                                <th>Emb</th>
                                <th style="text-align: center;">Qtd</th>
                                <th style="text-align: right;">Unitário</th>
                                <th style="text-align: right;">Subtotal</th>
                            </tr>
                        </thead>
                        <tbody>
            `;
            
            p.itens.forEach(i => {
                const subtotal = i.subtotal !== undefined ? i.subtotal : (i.quantidade * (i.preco_unit || 0));
                
                htmlDetalhes += `
                    <tr>
                        <td><strong>${i.codigo}</strong></td>
                        <td style="white-space: normal; word-break: break-word;">${i.nome}</td>
                        <td>${i.embalagem || 'UN'}</td>
                        <td style="text-align: center;"><strong>${i.quantidade}</strong></td>
                        <td style="text-align: right;">R$ ${(i.preco_unit || 0).toFixed(2).replace('.', ',')}</td>
                        <td style="text-align: right; color: var(--os-primary);"><strong>R$ ${subtotal.toFixed(2).replace('.', ',')}</strong></td>
                    </tr>
                `;
            });
            
            // Totalizador Final
            htmlDetalhes += `
                        </tbody>
                        <tfoot>
                            <tr>
                                <td colspan="5" style="text-align: right; font-weight: bold;">TOTAL DO PEDIDO:</td>
                                <td style="text-align: right; font-weight: 900; color: #15803d; font-size: 14px;">
                                    R$ ${(p.total_pedido || 0).toFixed(2).replace('.', ',')}
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            `;
        } else {
            htmlDetalhes += `<div class="os-empty-state">Este pedido não possui produtos registrados.</div>`;
        }

        bodyContainer.innerHTML = htmlDetalhes;
        
    } catch (err) {
        console.error(err);
        bodyContainer.innerHTML = `<div style="text-align: center; padding: 40px; color: #dc2626;">Falha ao carregar informações do pedido.<br><br>Verifique a conexão ou tente novamente.</div>`;
    }
}


// ---------------------- Alerta Visual Premium ----------------------
function showPremiumAlert(message, type = "warning") {
    const existing = document.getElementById("os-premium-alert-backdrop");
    if (existing) existing.remove();

    const iconMap = { warning: "⚠️", error: "🚫", info: "ℹ️", success: "✅" };
    const colorMap = { warning: "#D97706", error: "#DC2626", info: "#2563EB", success: "#16A34A" };
    const icon  = iconMap[type]  || iconMap.warning;
    const color = colorMap[type] || colorMap.warning;

    const backdrop = document.createElement("div");
    backdrop.id = "os-premium-alert-backdrop";
    backdrop.className = "os-modal-backdrop active";
    backdrop.style.zIndex = "9999";
    backdrop.innerHTML = `
        <div class="os-modal-dialog" style="max-width: 480px; padding: 0; border-radius: 12px; overflow: hidden;">
            <div class="os-modal-header" style="background: ${color}; border: none; padding: 16px 20px;">
                <h5 class="os-modal-title" style="color: #fff; font-size: 1rem; display: flex; align-items: center; gap: 8px; margin: 0;">
                    <span style="font-size: 1.3rem;">${icon}</span> Atenção
                </h5>
            </div>
            <div class="os-modal-body" style="padding: 20px 24px;">
                <p style="margin: 0; font-size: 0.9rem; color: #374151; line-height: 1.7;">${message}</p>
            </div>
            <div class="os-modal-footer" style="padding: 12px 24px; border-top: 1px solid #E5E7EB;">
                <button id="os-premium-alert-ok" class="os-btn os-btn-primary os-btn-sm">Entendido</button>
            </div>
        </div>
    `;

    document.body.appendChild(backdrop);
    const closeAlert = () => backdrop.remove();
    document.getElementById("os-premium-alert-ok").addEventListener("click", closeAlert);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeAlert(); });
}

// -----------------------------------------------------
// MODAL EXPORT NOVO (ENTREGAS/RETIRADAS)
// -----------------------------------------------------

document.addEventListener("DOMContentLoaded", () => {
    const btnExport = document.getElementById("btn-export-pdf");
    const modalExportOpcoes = document.getElementById("modal-export-opcoes");
    const modalExportOpcoesClose = document.getElementById("modal-export-opcoes-close");
    const btnExportRomaneio = document.getElementById("btn-export-romaneio-novo");
    const btnExportResumo = document.getElementById("btn-export-resumo-novo");
    const btnExportFormacaoAntigo = document.getElementById("btn-export-formacao-antigo");

    if (btnExport) {
        btnExport.addEventListener('click', () => {
            if (window.activeRelatorio === "captacao") {
                imprimirCaptacao();
                return;
            }

            // Check if valid state
            const isListagem = document.getElementById('painel-listagem').style.display !== 'none';
            const isRetTab = window.activeRelatorio === "retiradas" || window.activeRelatorio === "historico-retiradas";
            
            if (isListagem && !isRetTab) {
                // Entregas: Needs a selected checkbox
                const firstChecked = document.querySelector('.chk-carga-item:checked');
                if (!firstChecked) {
                    alert('Você precisa selecionar uma carga (marcar o checkbox) para exportar.');
                    return;
                }
            } else if (!isListagem && !isRetTab) {
                // Inside Entregas form
                if (!window.cargaEmGerenciamento) {
                    alert("Selecione uma carga ou entre em um relatório.");
                    return;
                }
            }
            // For Retiradas (Lote), we don't need validation here, it will just get all.
            
            // Adjust buttons text based on context
            if (isRetTab) {
                btnExportRomaneio.innerHTML = "🚚 Exportar Romaneio em Lote";
                btnExportResumo.innerHTML = "📦 Exportar Resumo em Lote";
                if (btnExportFormacaoAntigo) btnExportFormacaoAntigo.innerHTML = "📄 Formação de Carga em Lote";
            } else {
                btnExportRomaneio.innerHTML = "🚚 Conferência Carga e Descarga";
                btnExportResumo.innerHTML = "📦 Exportar Resumo de Produtos";
                if (btnExportFormacaoAntigo) btnExportFormacaoAntigo.innerHTML = "📄 Formação de Carga";
            }

            modalExportOpcoes.style.display = "flex";
        });
    }

    if (modalExportOpcoesClose) {
        modalExportOpcoesClose.addEventListener('click', () => {
            modalExportOpcoes.style.display = "none";
        });
    }

    // Helper to get all IDs on screen for Retiradas
    function getAllRetiradaIdsOnScreen() {
        // As rows have chk-carga-item with value = id
        const checkboxes = document.querySelectorAll('.chk-carga-item');
        const ids = Array.from(checkboxes).map(chk => chk.value).filter(val => val);
        return ids;
    }

    function doNovoExport(tipo) {
        let endpoint = "";
        const isRetTab = window.activeRelatorio === "retiradas" || window.activeRelatorio === "historico-retiradas";
        
        if (isRetTab) {
            const ids = getAllRetiradaIdsOnScreen();
            if (ids.length === 0) {
                alert("Nenhuma retirada encontrada na tela para exportar.");
                return;
            }
            const idsStr = ids.join(',');
            if (tipo === 'romaneio') {
                endpoint = `${window.API_BASE}/api/retiradas/romaneio-lote/pdf?ids=${idsStr}`;
            } else {
                endpoint = `${window.API_BASE}/api/retiradas/resumo-lote/pdf?ids=${idsStr}`;
            }
        } else {
            // Entregas
            let cargaId = "";
            const isListagem = document.getElementById('painel-listagem').style.display !== 'none';
            if (isListagem) {
                const firstChecked = document.querySelector('.chk-carga-item:checked');
                if (firstChecked) cargaId = firstChecked.value;
            } else {
                cargaId = window.cargaEmGerenciamento;
            }

            if (!cargaId) return;

            if (tipo === 'romaneio') {
                endpoint = `${window.API_BASE}/api/relatorios/romaneio-novo/${cargaId}/pdf`;
            } else {
                endpoint = `${window.API_BASE}/api/relatorios/resumo-produtos-novo/${cargaId}/pdf`;
            }
        }

        if (endpoint) {
            const token = window.Auth ? window.Auth.getToken() : '';
            const sep = endpoint.includes('?') ? '&' : '?';
            window.open(`${endpoint}${sep}token=${token}`, '_blank');
        }
        
        modalExportOpcoes.style.display = "none";
    }

    if (btnExportRomaneio) {
        btnExportRomaneio.addEventListener('click', () => doNovoExport('romaneio'));
    }
    if (btnExportResumo) {
        btnExportResumo.addEventListener('click', () => doNovoExport('resumo'));
    }
    if (btnExportFormacaoAntigo) {
        btnExportFormacaoAntigo.addEventListener('click', () => {
            modalExportOpcoes.style.display = "none";
            doLegacyExport();
        });
    }
});
