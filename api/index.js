// Điểm vào (entry point) cho Vercel Serverless Function — bọc ứng dụng Express đã biên dịch trong thư mục dist
process.env.TZ = process.env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';

const { createApp } = require('../dist/app.js');
const { connectDatabase } = require('../dist/config/db.js');

let app;
let dbPromise;

module.exports = async (req, res) => {
  try {
    // Dùng lại kết nối MongoDB giữa các lần gọi khi instance còn "ấm" để tránh mở kết nối mới mỗi request
    if (!dbPromise) {
      dbPromise = connectDatabase({ maxRetries: 2, retryIntervalMs: 500 });
    }
    await dbPromise;
  } catch (error) {
    dbPromise = undefined;
    console.error('[Vercel] Không thể kết nối MongoDB:', error);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        success: false,
        message: 'Không thể kết nối cơ sở dữ liệu. Vui lòng kiểm tra MONGODB_URI và cấu hình Network Access của MongoDB Atlas.',
      })
    );
    return;
  }

  if (!app) {
    app = createApp();
  }
  return app(req, res);
};
