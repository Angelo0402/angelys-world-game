# Angely's World — justfile (VM)
# Comandos reales del sweep nocturno, no inventados.
# Uso: just / just check / just typecheck / just levels

default:
    @just --list

# Typecheck completo + checker de niveles (lo que corre el sweep)
check: typecheck levels

# Build web (package.json: tsc && vite build). Rutas directas porque .bin puede venir vacío tras cambio de VM.
build:
    node node_modules/typescript/bin/tsc
    node node_modules/vite/bin/vite.js build

# tsc --noEmit, 0 errores esperado
typecheck:
    node node_modules/typescript/bin/tsc --noEmit

# Compila niveles a /tmp y corre el checker (22 niveles, gems/stars/portales)
levels:
    node node_modules/typescript/bin/tsc src/config.ts src/world/level.ts src/world/chapter10.ts --outDir /tmp/levelcheck --module commonjs --target es2023 --skipLibCheck --ignoreConfig
    node ~/workspace/goals/angely-s-world-game/hidden_files/overnight-loop/check-levels.cjs
