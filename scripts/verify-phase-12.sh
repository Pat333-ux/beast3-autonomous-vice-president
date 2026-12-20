```bash
#!/usr/bin/env bash

set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=================================================="
echo " BEAST 3.0 AUTONOMOUS VICE PRESIDENT"
echo " PHASE 12 VERIFICATION"
echo "=================================================="

fail() {
  echo ""
  echo "VERIFICATION FAILED: $1"
  exit 1
}

echo ""
echo "[1/5] Checking Node.js version..."

if ! command -v node >/dev/null 2>&1; then
  fail "Node.js is not installed."
fi

NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])")"

if [[ "$NODE_MAJOR" -lt 22 ]]; then
  fail "Node.js 22 or newer is required."
fi

node --version

echo ""
echo "[2/5] Checking npm version..."

if ! command -v npm >/dev/null 2>&1; then
  fail "npm is not installed."
fi

npm --version

echo ""
echo "[3/5] Checking installed dependencies..."

if [[ ! -d "node_modules" ]]; then
  fail "Dependencies are missing. Run npm ci from the repository root first."
fi

echo "Dependencies directory found."

echo ""
echo "[4/5] Running validation and production build..."

npm run check || fail "Validation or production build failed."

echo ""
echo "[5/5] Running dependency security audit..."

npm run security:audit || fail "Dependency security audit failed."

echo ""
echo "=================================================="
echo " PHASE 12 VERIFICATION COMMANDS COMPLETED"
echo "=================================================="
echo ""
echo "This script does not certify production readiness."
echo "Review test results, security findings, configuration,"
echo "database integration, and deployment evidence separately."
```
