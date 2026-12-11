#!/usr/bin/env node
/* ------------------------------------------------------------------ */
/* Generate a PFL_PRIVATE_PASSWORD_HASH value (round 3).               */
/*                                                                     */
/* Usage:                                                              */
/*   pnpm --filter @pfl/api auth:hash-password 'your-password'         */
/*   printf '%s' 'your-password' | pnpm --filter @pfl/api auth:hash-password */
/*                                                                     */
/* The password is read from the first argument or from stdin (pipe). */
/* It is NEVER printed, logged, or written to a file — only the hash  */
/* is printed, ready to paste into .env as                            */
/* PFL_PRIVATE_PASSWORD_HASH=<hash>. Minimum length: 8 characters.    */
/* ------------------------------------------------------------------ */
import { hashPassword } from '../lib/auth.js';

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

async function main(): Promise<void> {
  let password: string | undefined = process.argv[2];
  if (password === undefined) {
    if (process.stdin.isTTY) {
      console.error(
        'Usage: pnpm --filter @pfl/api auth:hash-password <password>\n' +
          "   or: printf '%s' '<password>' | pnpm --filter @pfl/api auth:hash-password\n" +
          'Passing the password as an argument leaves it in shell history;\n' +
          'piping via stdin is preferred.',
      );
      process.exit(2);
    }
    password = (await readStdin()).replace(/[\r\n]+$/, '');
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters long.');
    process.exit(1);
  }
  // Only the hash goes to stdout — never the password.
  console.log(`PFL_PRIVATE_PASSWORD_HASH=${hashPassword(password)}`);
}

main().catch((err: unknown) => {
  console.error('auth:hash-password failed', err);
  process.exit(1);
});
