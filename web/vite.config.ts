import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // IPv4 explícito: no Windows o Vite sobe só em ::1 (IPv6) e o `adb reverse`, usado para testar
    // no celular pelo cabo USB, só alcança 127.0.0.1
    host: '127.0.0.1',
    proxy: {
      '/api': 'http://127.0.0.1:8080',
    },
  },
});
