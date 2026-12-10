const AUTH_CONTINUE_URL = "https://base-infra.web.app/login";

function projectId(): string {
  if (process.env.GCLOUD_PROJECT) return process.env.GCLOUD_PROJECT;
  if (process.env.GCP_PROJECT) return process.env.GCP_PROJECT;
  try {
    return JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId || "rerond-c747b";
  } catch {
    return "rerond-c747b";
  }
}

export async function enviarConviteDefinirSenha(email: string): Promise<boolean> {
  try {
    const { GoogleAuth } = await import("google-auth-library");
    const auth = new GoogleAuth({
      scopes: ["https://www.googleapis.com/auth/identitytoolkit", "https://www.googleapis.com/auth/cloud-platform"],
    });
    const client = await auth.getClient();
    const token = await client.getAccessToken();
    if (!token.token) {
      console.error("convite senha: sem token");
      return false;
    }
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${projectId()}/accounts:sendOobCode`,
      {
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
      },
    );
    if (!res.ok) {
      console.error("convite senha", res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error("convite senha", err);
    return false;
  }
}
