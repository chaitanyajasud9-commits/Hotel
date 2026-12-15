import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import ts from 'typescript';

function staticLabelPlugin() {
  const sourceRoot = `${path.resolve(__dirname, 'src').replace(/\\/g, '/')}/`;
  const translatorPath = path.resolve(__dirname, 'src/localization/translator.ts').replace(/\\/g, '/');
  const translatableAttributes = new Set(['alt', 'aria-label', 'description', 'eyebrow', 'label', 'placeholder', 'title']);
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();

  return {
    name: 'restaurant-static-localization',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      const idPath = id.split('?')[0].replace(/^\/(?=[A-Za-z]:[\\/])/, '');
      const filePath = path.resolve(idPath).replace(/\\/g, '/');
      if (!filePath.startsWith(sourceRoot) || !filePath.endsWith('.tsx') || filePath.includes('/localization/')) return null;
      const sourceFile = ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const replacements: { start: number; end: number; value: string }[] = [];
      const replaceStringBranches = (node: ts.Expression | undefined) => {
        if (!node) return;
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
          if (normalize(node.text)) {
            replacements.push({ start: node.getStart(sourceFile), end: node.getEnd(), value: `translateStatic(${JSON.stringify(node.text)})` });
          }
          return;
        }
        if (ts.isParenthesizedExpression(node)) replaceStringBranches(node.expression);
        else if (ts.isConditionalExpression(node)) {
          replaceStringBranches(node.whenTrue);
          replaceStringBranches(node.whenFalse);
        }
      };
      const visit = (node: ts.Node) => {
        if (ts.isJsxText(node)) {
          const label = normalize(node.text);
          if (label && /[A-Za-z\u0900-\u097F]/.test(label)) {
            const hasLineBreak = /[\r\n]/.test(node.text);
            const leading = !hasLineBreak && /^\s/.test(node.text) ? ' ' : '';
            const trailing = !hasLineBreak && /\s$/.test(node.text) ? ' ' : '';
            replacements.push({
              start: node.getStart(sourceFile),
              end: node.getEnd(),
              value: `${leading}{translateStatic(${JSON.stringify(label)})}${trailing}`,
            });
          }
          return;
        }
        if (ts.isJsxAttribute(node) && translatableAttributes.has(node.name.getText(sourceFile))) {
          if (node.initializer && ts.isStringLiteral(node.initializer)) {
            replacements.push({
              start: node.initializer.getStart(sourceFile),
              end: node.initializer.getEnd(),
              value: `{translateStatic(${JSON.stringify(node.initializer.text)})}`,
            });
            return;
          }
          if (node.initializer && ts.isJsxExpression(node.initializer)) {
            replaceStringBranches(node.initializer.expression);
          }
        } else if (ts.isJsxExpression(node) && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
          replaceStringBranches(node.expression);
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
      if (!replacements.length) return null;

      let output = code;
      for (const replacement of replacements.sort((a, b) => b.start - a.start)) {
        output = `${output.slice(0, replacement.start)}${replacement.value}${output.slice(replacement.end)}`;
      }
      if (!code.includes('translateStatic')) {
        let relativeImport = path.relative(path.dirname(filePath), translatorPath).replace(/\\/g, '/');
        if (!relativeImport.startsWith('.')) relativeImport = `./${relativeImport}`;
        output = `import { translateStatic } from ${JSON.stringify(relativeImport)};\n${output}`;
      }
      return { code: output, map: null };
    },
  };
}

export default defineConfig(({ mode }) => {
  const envDir = path.resolve(__dirname, '..');
  const env = loadEnv(mode, envDir, '');
  const apiPort = Number(env.PORT || '4000');
  const apiUrl = new URL(env.API_BASE_URL || `http://127.0.0.1:${apiPort}`);
  const apiUrlPort = Number(apiUrl.port || (apiUrl.protocol === 'https:' ? '443' : '80'));
  if (apiUrlPort !== apiPort) {
    throw new Error(`API_BASE_URL port (${apiUrlPort}) must match PORT (${apiPort})`);
  }
  const clientPort = Number(env.CLIENT_PORT || '5173');

  return {
    envDir,
    plugins: [staticLabelPlugin(), react()],
    server: {
      host: '0.0.0.0',
      port: clientPort,
      strictPort: true,
        allowedHosts: [
'hotels.cspstart.store'
      ],
      proxy: {
        '/api': { target: apiUrl.origin, changeOrigin: true },
        '/uploads': { target: apiUrl.origin, changeOrigin: true },
        '/socket.io': { target: apiUrl.origin, changeOrigin: true, ws: true },
      },
    },
  };
});
