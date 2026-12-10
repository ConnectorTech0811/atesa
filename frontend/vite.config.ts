/// <reference types="vitest" />

import legacy from '@vitejs/plugin-legacy'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/**
 * Completa o dist/sw.js com a lista de arquivos do build (para o app abrir offline no navegador)
 * e com uma versão que muda a cada build, para o navegador trocar o cache antigo.
 * Os arquivos "-legacy" só servem a navegadores antigos: ficam de fora da pré-carga
 * (o service worker os guarda quando forem pedidos).
 */
function atesaServiceWorker(): Plugin {
  let outDir = 'dist'
  return {
    name: 'atesa-sw',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const arquivoSw = join(outDir, 'sw.js')
      const pastaAssets = join(outDir, 'assets')
      if (!existsSync(arquivoSw) || !existsSync(pastaAssets)) return
      const assets = readdirSync(pastaAssets)
        .filter((f) => /\.(js|css)$/.test(f) && !f.includes('-legacy'))
        .sort()
        .map((f) => `/assets/${f}`)
      const precache = ['/manifest.json', '/atesa_logo.png', '/favicon.svg', ...assets]
      const versao = createHash('sha256').update(assets.join('|')).digest('hex').slice(0, 12)
      const fonte = readFileSync(arquivoSw, 'utf8').replace('__ATESA_SW_VERSAO__', versao)
      writeFileSync(arquivoSw, `self.__ATESA_PRECACHE = ${JSON.stringify(precache)};\n${fonte}`)
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    legacy(),
    atesaServiceWorker(),
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
  }
})
