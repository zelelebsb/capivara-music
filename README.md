# Capivara Music 🥁

PWA **100% offline** de charts em **1 página focados em bateria** para uso em tablet no palco (Android ou iPad), sem depender de internet ou loja de aplicativos.

## Recursos para bateristas

- **1 página fixa sem rolagem:** todas as seções visíveis ao mesmo tempo (`4×4`, `6×3`, `3×6` ou `2×N`).
- **Cores por parte (leitura à distância):** Verde (`It`), Azul (`V`), Amarelo (`Pr`), Vermelho (`R1`), Magenta (`R2`), Roxo (`P`) e Turquesa (`F`), com selo colorido **`→ PRÓXIMA`** sempre que a parte vai mudar.
- **100% Offline (Service Worker):** zero dependências externas (sem CDN). Depois do primeiro acesso, funciona até em **Modo Avião**.
- **Modo Palco:** tema escuro padrão (alternável para claro), **Tela Acesa (`Wake Lock`)** para o tablet não apagar durante o culto e suporte a pedal Bluetooth (`←` / `→` / `PageUp` / `PageDown`).
- **Metrônomo visual + clique opcional:** acompanha o BPM da música com ajuste rápido `−` / `+`.
- **Edição e backup offline:** clique em `✏️` em qualquer bloco para editar intensidade, peças do kit, levada e virada; exporte ou importe charts em `.json` direto no tablet.
- **Modo Cifra Completa:** alterne em 1 toque entre o mapa de bateria e a cifra completa com acordes + letra.

## Como instalar offline no tablet

Acesse o site publicado no GitHub Pages:
**`https://zelelebsb.github.io/capivara-music/`**

1. Abra o link uma vez conectado à internet e aguarde aparecer **`● Offline pronto`** no topo.
2. Instale na tela inicial:
   - **Android (Chrome / Edge):** toque no menu `⋮` → **Instalar app** (ou *Adicionar à tela inicial*).
   - **iPad (Safari):** toque no botão **Compartilhar** → **Adicionar à Tela de Início**.
3. Pronto! Abra pelo ícone **Capivara Music** — funciona em tela cheia e **100% offline**.

## Músicas incluídas na v1

- **Tu És + É Ele (Ao Vivo no Jesus Vida Verão)** — fhop music, Paulo & Rebeca, Emi Sousa (`Tom: A`, `71 BPM`, `5:32`, 16 seções em `4×4`)
- **Tu És + Águas Purificadoras (Ao Vivo — A Boa Parte)** — fhop music (`Tom: D`, `71 BPM`, `7:57`, 18 seções em `6×3`)

## Como adicionar novas músicas

- **Direto no tablet:** clique em **`➕ Importar`** e selecione um arquivo `.json` no mesmo formato dos arquivos em `songs/`.
- **Pelo GitHub:** adicione um novo JSON em `songs/`, registre-o em `songs/index.json` e inclua o caminho em `PRECACHE_URLS` no `sw.js` (incrementando `CACHE_NAME` para `capivara-music-v2`, etc.).
