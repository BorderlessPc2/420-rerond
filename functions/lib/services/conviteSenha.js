"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.enviarConviteDefinirSenha = enviarConviteDefinirSenha;
const AUTH_CONTINUE_URL = "https://base-infra.web.app/login";
function projectId() {
    if (process.env.GCLOUD_PROJECT)
        return process.env.GCLOUD_PROJECT;
    if (process.env.GCP_PROJECT)
        return process.env.GCP_PROJECT;
    try {
        return JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId || "rerond-c747b";
    }
    catch {
        return "rerond-c747b";
    }
}
async function enviarConviteDefinirSenha(email) {
    try {
        const { GoogleAuth } = await Promise.resolve().then(() => __importStar(require("google-auth-library")));
        const auth = new GoogleAuth({
            scopes: ["https://www.googleapis.com/auth/identitytoolkit", "https://www.googleapis.com/auth/cloud-platform"],
        });
        const client = await auth.getClient();
        const token = await client.getAccessToken();
        if (!token.token) {
            console.error("convite senha: sem token");
            return false;
        }
        const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId()}/accounts:sendOobCode`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token.token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                requestType: "PASSWORD_RESET",
                email,
                continueUrl: AUTH_CONTINUE_URL,
            }),
        });
        if (!res.ok) {
            console.error("convite senha", res.status, await res.text());
            return false;
        }
        return true;
    }
    catch (err) {
        console.error("convite senha", err);
        return false;
    }
}
//# sourceMappingURL=conviteSenha.js.map