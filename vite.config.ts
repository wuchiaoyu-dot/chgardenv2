import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';
const isUserOrOrgPages = repoName.endsWith('.github.io');
const pagesBase = process.env.VITE_BASE_PATH
  ?? (process.env.GITHUB_ACTIONS && repoName && !isUserOrOrgPages ? `/${repoName}/` : '/');

export default defineConfig({
  plugins: [react()],
  base: pagesBase,
});
