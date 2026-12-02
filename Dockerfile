# ==============================================================================
# Giai đoạn 1: Biên dịch mã nguồn TypeScript (Builder Stage)
# ==============================================================================
FROM node:22-alpine AS builder

WORKDIR /app

# Sao chép tệp cấu hình package để tận dụng bộ nhớ đệm (Docker Layer Cache)
COPY package*.json tsconfig.json ./

# Cài đặt đầy đủ dependencies (bao gồm devDependencies để biên dịch TypeScript)
RUN npm ci

# Sao chép mã nguồn Backend
COPY src ./src

# Biên dịch TypeScript sang JavaScript (thư mục dist)
RUN npm run build

# ==============================================================================
# Giai đoạn 2: Môi trường chạy thực tế tối ưu & bảo mật (Production Runner)
# ==============================================================================
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

COPY package*.json ./

# Chỉ cài đặt dependencies runtime để giữ image gọn nhẹ
RUN npm ci --omit=dev && npm cache clean --force

# Sao chép bản build từ giai đoạn builder
COPY --from=builder /app/dist ./dist

# Tạo sẵn thư mục lưu trữ tệp tải lên và phân quyền cho user non-root 'node'
RUN mkdir -p /app/uploads/homeworks /app/uploads/avatars && chown -R node:node /app

USER node

EXPOSE 5000

# Kiểm tra sức khỏe container định kỳ qua endpoint /api/health
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
