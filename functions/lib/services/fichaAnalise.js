"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseEtapa = parseEtapa;
exports.apontamentosDeItens = apontamentosDeItens;
exports.identificacaoDaSolicitacao = identificacaoDaSolicitacao;
exports.aplicarResultadoNaFicha = aplicarResultadoNaFicha;
exports.runCompatibilizacao = runCompatibilizacao;
const firestore_1 = require("firebase-admin/firestore");
const volumesAnalise_1 = require("../config/volumesAnalise");
const documentIndexService_1 = require("./documentIndexService");
const openaiService_1 = require("./openaiService");
const providerCall_1 = require("./providerCall");
const analysisJobFinalizers_1 = require("./analysisJobFinalizers");
const firestoreSanitizer_1 = require("./firestoreSanitizer");
function parseEtapa(value) {
    if (!value || typeof value !== "object")
        return null;
    const raw = value;
    if (raw.tipo !== "volume" && raw.tipo !== "compatibilizacao")
        return null;
    return {
        tipo: raw.tipo,
        volumeId: raw.volumeId ? String(raw.volumeId) : undefined,
        volumeNome: raw.volumeNome ? String(raw.volumeNome) : undefined,
    };
}
function apontamentosDeItens(itens) {
    return itens
        .filter((item) => {
        if (!item || typeof item !== "object")
            return false;
        const row = item;
        return Boolean(row.status && row.status !== "OK" && row.item);
    })
        .map((item) => {
        const linhas = [`**${item.item}**`];
        if (item.situacaoEncontrada?.trim())
            linhas.push(item.situacaoEncontrada.trim());
        if (item.orientacao?.trim())
            linhas.push(item.orientacao.trim());
        return linhas.join("\n");
    })
        .join("\n\n");
}
function texto(value) {
    return typeof value === "string" ? value.trim() : "";
}
function identificacaoDaSolicitacao(data, extraidos) {
    const extra = extraidos ?? {};
    return {
        concessionaria: texto(data.nomeConcessionaria),
        tipoProjeto: texto(data.tipoAnaliseNomeUsado) || texto(data.tipoAnaliseDescricao) || texto(data.tipoAnaliseId),
        fase: texto(data.faseProjeto),
        interessado: texto(data.interessado),
        rodovia: texto(extra.rodovia) || texto(data.rodovia),
        kilometragem: texto(extra.kilometragem) || texto(data.kilometragem) || undefined,
        municipio: texto(extra.municipio) || texto(data.municipioEstado) || undefined,
        uf: texto(extra.uf) || texto(data.uf) || undefined,
        numeroArt: texto(extra.numeroArt) || texto(data.numeroArt) || undefined,
        responsavelTecnico: texto(extra.responsavelTecnico) || texto(data.responsavelTecnico) || undefined,
    };
}
function parseFicha(value) {
    if (!value || typeof value !== "object")
        return null;
    const raw = value;
    const id = raw.identificacao;
    if (!id || typeof id !== "object")
        return null;
    const identificacao = id;
    const volumes = Array.isArray(raw.volumes)
        ? raw.volumes
            .filter((item) => item && typeof item === "object")
            .map((item) => {
            const volume = item;
            return {
                volumeId: String(volume.volumeId ?? ""),
                nome: String(volume.nome ?? ""),
                apontamentos: String(volume.apontamentos ?? ""),
            };
        })
            .filter((volume) => volume.volumeId)
        : undefined;
    return {
        identificacao: {
            concessionaria: texto(identificacao.concessionaria),
            tipoProjeto: texto(identificacao.tipoProjeto),
            fase: texto(identificacao.fase),
            interessado: texto(identificacao.interessado),
            rodovia: texto(identificacao.rodovia),
            kilometragem: texto(identificacao.kilometragem) || undefined,
            municipio: texto(identificacao.municipio) || undefined,
            uf: texto(identificacao.uf) || undefined,
            numeroArt: texto(identificacao.numeroArt) || undefined,
            responsavelTecnico: texto(identificacao.responsavelTecnico) || undefined,
        },
        apontamentos: texto(raw.apontamentos),
        volumes,
        compatibilizacao: texto(raw.compatibilizacao) || undefined,
        parcial: raw.parcial === true,
    };
}
function aplicarResultadoNaFicha(params) {
    const base = parseFicha(params.anterior);
    const identificacao = { ...(base?.identificacao ?? {}), ...limparVazios(params.identificacao) };
    if (!params.etapa || params.etapa.tipo !== "volume" || !params.etapa.volumeId) {
        return {
            identificacao,
            apontamentos: params.apontamentos,
            volumes: base?.volumes,
            compatibilizacao: base?.compatibilizacao,
            parcial: false,
        };
    }
    const volume = {
        volumeId: params.etapa.volumeId,
        nome: params.etapa.volumeNome || params.etapa.volumeId,
        apontamentos: params.apontamentos,
    };
    const volumes = [...(base?.volumes ?? []).filter((item) => item.volumeId !== volume.volumeId), volume];
    const esperados = params.volumesEsperados?.length
        ? params.volumesEsperados
        : (0, volumesAnalise_1.idsVolumesDoTipo)(params.tipoAnaliseId);
    const parcial = esperados.length > 0 && esperados.some((id) => !volumes.some((item) => item.volumeId === id));
    const apontamentos = volumes
        .map((item) => `## ${item.nome}\n${item.apontamentos}`.trim())
        .join("\n\n");
    return {
        identificacao,
        apontamentos,
        volumes,
        compatibilizacao: base?.compatibilizacao,
        parcial,
    };
}
function limparVazios(id) {
    return {
        concessionaria: id.concessionaria,
        tipoProjeto: id.tipoProjeto,
        fase: id.fase,
        interessado: id.interessado,
        rodovia: id.rodovia,
        ...(id.kilometragem ? { kilometragem: id.kilometragem } : {}),
        ...(id.municipio ? { municipio: id.municipio } : {}),
        ...(id.uf ? { uf: id.uf } : {}),
        ...(id.numeroArt ? { numeroArt: id.numeroArt } : {}),
        ...(id.responsavelTecnico ? { responsavelTecnico: id.responsavelTecnico } : {}),
    };
}
async function runCompatibilizacao(params) {
    await params.jobRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
        state: "analyzing",
        progress: 40,
        stage: "compatibilizacao",
        heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }));
    await params.jobRef.collection("progress").doc("live").set((0, firestoreSanitizer_1.sanitizeForFirestore)({
        state: "analyzing",
        progress: 40,
        stage: "compatibilizacao",
        heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }), { merge: true });
    await params.solicitacaoRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
        analiseJobStatus: "analyzing",
        analiseJobProgress: 40,
        analiseJobStage: "compatibilizacao",
        heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }));
    const ficha = parseFicha(params.data.fichaAnalise) ?? {
        identificacao: identificacaoDaSolicitacao(params.data, null),
        apontamentos: "",
        parcial: true,
    };
    const volumes = ficha.volumes ?? [];
    const corpo = volumes.length
        ? volumes.map((volume) => `## ${volume.nome}\n${volume.apontamentos}`).join("\n\n")
        : ficha.apontamentos || "Nenhum volume analisado.";
    const checklist = typeof params.data.checklistConformidade === "string"
        ? params.data.checklistConformidade.slice(0, 6000)
        : "";
    const urls = Array.isArray(params.data.arquivos)
        ? params.data.arquivos.map((item) => String(item))
        : [];
    const { chunks } = await (0, documentIndexService_1.loadDocumentChunksFromIndex)(params.solicitacaoRef.firestore, params.solicitacaoRef.id, urls.map((url) => ({ url })));
    const indice = chunks
        .slice(0, 24)
        .map((chunk) => {
        const pagina = chunk.pageStart != null ? ` p.${chunk.pageStart}` : "";
        return `- ${chunk.documentName}${pagina}: ${chunk.text.slice(0, 420)}`;
    })
        .join("\n");
    const prompt = [
        "Compatibilize os volumes já analisados de um projeto de rodovia.",
        "Aponte só inconsistência entre volumes (memorial × projeto, km, fase, código × conteúdo).",
        "Não repita ausência que já está nos apontamentos de um único volume.",
        "Cite arquivo e página quando o trecho do índice permitir.",
        "Responda em markdown, um apontamento por bloco. Se não houver conflito, responda: Nenhum conflito entre os volumes.",
        "",
        "## Fichas dos volumes",
        corpo,
        checklist ? `## Checklist\n${checklist}` : "",
        indice ? `## Índice (arquivo e página)\n${indice}` : "",
    ].filter(Boolean).join("\n");
    const resposta = await (0, providerCall_1.providerCall)({
        jobRef: params.jobRef,
        solicitacaoRef: params.solicitacaoRef,
        parts: [(0, openaiService_1.buildTextInput)(prompt)],
        options: { maxOutputTokens: 2500, temperature: 0.1 },
    });
    const compatibilizacao = (resposta.content || "").trim() || "Nenhum conflito entre os volumes.";
    const proxima = {
        ...ficha,
        compatibilizacao,
        parcial: false,
        apontamentos: [ficha.apontamentos, `## Compatibilização\n${compatibilizacao}`].filter(Boolean).join("\n\n"),
    };
    await params.solicitacaoRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
        fichaAnalise: proxima,
        analiseEtapa: firestore_1.FieldValue.delete(),
        analisadoPorIA: true,
        analiseJobStatus: "completed",
        analiseJobProgress: 100,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }));
    await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
        jobRef: params.jobRef,
        solicitacaoRef: params.solicitacaoRef,
        jobId: params.jobId,
        state: "completed",
        progress: 100,
    });
}
//# sourceMappingURL=fichaAnalise.js.map