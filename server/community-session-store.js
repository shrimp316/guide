import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The anonymous lookup session is separate from the user's phone/game account.
// Windows stores only a CurrentUser-DPAPI-protected session token, outside the site.
export function createSessionStore(directory = join(homedir(), '.cache', 'brick-community')) {
  const windows = process.platform === 'win32';
  const path = join(directory, windows ? 'session.dpapi' : 'session.json');
  const wrap = (input, decrypt = false) => new Promise((resolve, reject) => {
    const command = decrypt
      ? '$s=ConvertTo-SecureString -String ([Console]::In.ReadToEnd()); [Console]::Out.Write([Net.NetworkCredential]::new("",$s).Password)'
      : '$s=ConvertTo-SecureString -String ([Console]::In.ReadToEnd()) -AsPlainText -Force; [Console]::Out.Write((ConvertFrom-SecureString -SecureString $s))';
    const child = spawn(join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; " + command], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        // A PowerShell 7 parent can otherwise hide Windows PowerShell's Security module.
        env: Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'psmodulepath')),
      });
    let output = ''; let failed = false;
    const timer = setTimeout(() => { failed = true; child.kill(); }, 15000);
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 100000) { failed = true; child.kill(); } });
    child.stderr.resume(); // Do not log credential-bearing subprocess diagnostics.
    child.on('error', () => { clearTimeout(timer); reject(new Error('조회 세션 보호 저장소를 열지 못했습니다.')); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code || failed || !output) reject(new Error('조회 세션 보호 저장소를 열지 못했습니다.'));
      else resolve(output.trim());
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
  function validate(session) {
    if (!session || typeof session.sessionToken !== 'string' || !session.sessionToken || session.sessionToken.length > 16000) {
      throw new Error('저장된 조회 세션 형식이 올바르지 않습니다.');
    }
    return { sessionToken: session.sessionToken };
  }
  return {
    directory,
    async load() {
      let stored;
      try { stored = await readFile(path, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
      return validate(JSON.parse(windows ? await wrap(stored, true) : stored));
    },
    async save(session) {
      const json = JSON.stringify(validate(session));
      const stored = windows ? await wrap(json) : json;
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = `${path}.${process.pid}.tmp`;
      await writeFile(temporary, stored, { mode: 0o600 });
      await rename(temporary, path);
    },
  };
}
