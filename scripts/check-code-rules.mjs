import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const rootDir = process.cwd();
const scanRoots = [
  path.join(rootDir, 'src'),
  path.join(rootDir, 'supabase', 'functions'),
];

const violations = [];

function walkFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.expo') {
        continue;
      }
      results.push(...walkFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

function checkComments(filePath, content) {
  const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
  const scriptKind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.ES2022, false, scriptKind);
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, false, ts.LanguageVariant.JSX, content);
  let token = scanner.scan();
  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      const pos = sourceFile.getLineAndCharacterOfPosition(scanner.getTokenPos());
      violations.push(`${rel}:${pos.line + 1}: Comment detected in application source code`);
    }
    token = scanner.scan();
  }
}

function checkBoundaries(filePath, content) {
  const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
  if (rel.includes('.test.')) {
    return;
  }
  const importRegex = /from\s+['"]([^'"]+)['"]/g;
  let match = importRegex.exec(content);
  while (match !== null) {
    const specifier = match[1];
    if (
      (rel.startsWith('src/components/') ||
        rel.startsWith('src/theme/') ||
        rel.startsWith('src/i18n/') ||
        rel.startsWith('src/lib/')) &&
      specifier.startsWith('@/features/')
    ) {
      violations.push(`${rel}: Layer violation importing ${specifier}`);
    }
    if (
      (rel.startsWith('src/components/') || rel.startsWith('src/app/')) &&
      (specifier === '@supabase/supabase-js' || specifier.startsWith('@/lib/supabase'))
    ) {
      violations.push(`${rel}: Direct Supabase import forbidden in UI/route layer (${specifier})`);
    }
    match = importRegex.exec(content);
  }
}

for (const scanRoot of scanRoots) {
  for (const file of walkFiles(scanRoot)) {
    const content = fs.readFileSync(file, 'utf8');
    checkComments(file, content);
    checkBoundaries(file, content);
  }
}

if (violations.length > 0) {
  for (const v of violations) {
    process.stderr.write(`${v}\n`);
  }
  process.stderr.write(`Found ${violations.length} code rule violation(s).\n`);
  process.exit(1);
}

process.stdout.write('Code rules check passed: 0 comments, 0 layer boundary violations.\n');
