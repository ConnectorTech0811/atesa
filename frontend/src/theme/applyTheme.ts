/**
 * Aplica a identidade visual da empresa (cores e nome) definida no .env
 * sobre as variáveis CSS padrão (theme/variables.css). Isso permite que
 * o mesmo código seja buildado para empresas diferentes apenas trocando
 * o arquivo .env, sem alterar nenhuma linha de CSS ou componente.
 */
/** Marca injetada pelo servidor da OCI (server/oci.js) — uma imagem para todas as cooperativas. */
type Marca = { nome?: string; logo?: string };
function marcaDoServidor(): Marca {
  if (typeof window === 'undefined') return {};
  return (window as unknown as { __MARCA__?: Marca }).__MARCA__ ?? {};
}

/** Logotipo provisório com o nome, para cooperativa sem arquivo de logo. */
function logoTexto(nome: string): string {
  const t = nome.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80" viewBox="0 0 320 80">`
    + `<text x="160" y="52" font-family="Arial, sans-serif" font-size="34" font-weight="700" fill="#2e7d32" text-anchor="middle">${t}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function applyTheme(): void {
  const root = document.documentElement.style;
  const env = import.meta.env;

  const mapeamento: Record<string, string | undefined> = {
    '--atesa-green': env.VITE_BRAND_PRIMARY_COLOR,
    '--atesa-green-dark': env.VITE_BRAND_PRIMARY_DARK,
    '--atesa-green-light': env.VITE_BRAND_PRIMARY_LIGHT,
    '--atesa-gray': env.VITE_BRAND_SECONDARY_COLOR,

    '--ion-color-primary': env.VITE_BRAND_PRIMARY_COLOR,
    '--ion-color-primary-shade': env.VITE_BRAND_PRIMARY_DARK,
    '--ion-color-primary-tint': env.VITE_BRAND_PRIMARY_LIGHT,

    '--ion-color-secondary': env.VITE_BRAND_SECONDARY_COLOR,

    '--ion-background-color': env.VITE_BRAND_BACKGROUND,
  };

  Object.entries(mapeamento).forEach(([variavel, valor]) => {
    if (valor) root.setProperty(variavel, valor);
  });

  const nome = marcaDoServidor().nome || env.VITE_APP_NAME;
  if (nome) document.title = nome;
}

export function getLogoPath(): string {
  const m = marcaDoServidor();
  if (m.logo) return m.logo;
  if (m.nome) return logoTexto(m.nome);
  return import.meta.env.VITE_BRAND_LOGO || '/atesa_logo.png';
}

export function getAppName(): string {
  return marcaDoServidor().nome || import.meta.env.VITE_APP_NAME || 'ATESA';
}
