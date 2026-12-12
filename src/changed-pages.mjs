// In ra các file .html đổi nội dung thật giữa hai commit, bỏ qua thay đổi chỉ do mã phiên bản ?v= của CSS/JS
// hoặc chỉ do dòng "cập nhật dd/mm/yyyy" tự đổi theo ngày build.
// Dùng: node src/changed-pages.mjs HEAD~1 HEAD   → mỗi dòng một file, dùng cho bước IndexNow trong build.yml
import { execFileSync } from 'node:child_process';
const [base = 'HEAD~1', head = 'HEAD'] = process.argv.slice(2);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const show = (rev, f) => { try { return execFileSync('git', ['show', `${rev}:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const strip = s => s.replace(/([?&])v=[0-9a-z]+/gi, '$1v=').replace(/cập nhật \d{1,2}\/\d{1,2}\/\d{4}/g, 'cập nhật');
const files = git('diff', '--name-only', '--diff-filter=AM', base, head).split('\n').filter(f => /\.html$/.test(f));
const out = [];
for (const f of files) {
  const a = show(base, f), b = show(head, f);
  if (b === null) continue;
  if (a === null || strip(a) !== strip(b)) out.push(f);
}
console.error(`changed-pages: ${files.length} file html đổi, ${out.length} file đổi nội dung thật`);
if (out.length) console.log(out.join('\n'));
