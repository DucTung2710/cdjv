# discord-service-shop

Project web bán hàng **Super Order** dùng Node.js + Express + EJS, lưu dữ liệu bằng file JSON.

## Chạy local

```bash
npm install
cp .env.example .env
npm start
```

Mở:

```text
http://localhost:3000
```

Admin:

```text
http://localhost:3000/admin/login
```

Tài khoản mặc định nằm trong `data/admin.json`:

```text
tung / 123@123a
```

## QR thanh toán và bill

Ảnh QR nằm ở `public/images/payment-qr.png`. Avatar/logo nằm ở `public/images/avatar.png`. Ảnh bìa trang chủ nằm ở `public/images/cover.png`.

Bạn có thể thay các file ảnh này bằng ảnh mới cùng tên để đổi giao diện mà không cần sửa code.

Ảnh bill khách upload sẽ được lưu vào `public/uploads/proofs`. Thư mục này có `.gitkeep` để giữ cấu trúc, còn ảnh upload thật đã được ignore trong `.gitignore` để tránh đẩy bill khách lên GitHub.

Khi gửi Discord webhook, nếu khách có upload bill thì embed sẽ kèm link/ảnh bill. Nếu không có ảnh, embed sẽ ghi `Khách chưa up ảnh`.

## Mô tả dịch vụ và lưu ý đặt hàng

Mỗi dịch vụ có 2 nội dung riêng:

- `description`: mô tả ngắn hiển thị ở card dịch vụ và trang chi tiết.
- `orderNotice`: lưu ý riêng hiển thị ở trang đặt hàng của dịch vụ đó.

Admin có thể sửa cả hai trong `/admin/services`. Lưu ý đặt hàng không dùng chung với mô tả dịch vụ.

## Mục Legit

Trang chủ có mục `Legit` để khách gửi đánh giá. Dữ liệu được lưu ở `data/legits.json`.

Admin quản lý tại:

```text
/admin/legits
```

Admin có thể xóa những legit phản cảm hoặc không phù hợp. Nội dung legit được escape khi hiển thị để hạn chế HTML injection.

## Khu khách xem trạng thái đơn

Khách có thể vào:

```text
/my-orders
```

Khách phải đăng nhập Discord để xem đơn. Trang này chỉ hiển thị những đơn có `discordUserId` trùng với Discord ID đang đăng nhập, tránh lộ đơn của khách khác.

Sau khi đặt hàng thành công, trang success có nút `Xem trạng thái đơn` dẫn về `/my-orders?orderId=...`.

## Cập nhật code không mất dịch vụ đã thêm

Nếu bạn đã thêm dịch vụ trực tiếp trên VPS, hãy backup dữ liệu trước khi thay code:

```bash
cp /root/discord-service/data/services.json /root/services.backup.json
cp /root/discord-service/data/orders.json /root/orders.backup.json
cp /root/discord-service/data/legits.json /root/legits.backup.json 2>/dev/null || true
```

Sau khi clone/upload code mới, restore lại:

```bash
cp /root/services.backup.json /root/discord-service/data/services.json
cp /root/orders.backup.json /root/discord-service/data/orders.json
cp /root/legits.backup.json /root/discord-service/data/legits.json 2>/dev/null || true
```

Không xóa thư mục `data` nếu muốn giữ dịch vụ, đơn hàng và legit cũ.

## Biến môi trường

```env
PORT=3000
SESSION_SECRET=change-this-secret
DISCORD_WEBHOOK_URL=
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_REDIRECT_URI=https://dichvudiscord.xyz/auth/discord/callback
```

`DISCORD_WEBHOOK_URL` có thể để trống. Khi có đơn mới, app vẫn lưu đơn bình thường nếu webhook không được cấu hình.

## Đăng nhập Discord cho khách

Tính năng này dùng Discord OAuth2 chính thức, chỉ lấy Discord ID, username và avatar. Website không thu mật khẩu, token, mã 2FA hoặc recovery code của khách.

Khách bắt buộc phải đăng nhập Discord trước khi đặt hàng. Nếu chưa đăng nhập, nút Đặt hàng sẽ bị khóa và server cũng sẽ từ chối tạo đơn.

Các route người dùng:

```text
/login/discord
/logout/discord
/auth/discord
/auth/discord/callback
```

Bạn có thể dùng app/bot Discord cũ trong Developer Portal, nhưng web login cần `Client ID` và `Client Secret`, không dùng bot token.

1. Vào Discord Developer Portal: https://discord.com/developers/applications
2. Tạo app mới hoặc chọn app bot của shop.
3. Vào mục `OAuth2`.
4. Copy `Client ID` và điền vào `DISCORD_CLIENT_ID`.
5. Bấm `Reset Secret` hoặc copy `Client Secret`, điền vào `DISCORD_CLIENT_SECRET`.
6. Trong `Redirects`, thêm đúng URL:

```text
https://dichvudiscord.xyz/auth/discord/callback
```

7. Trên VPS sửa `.env`, sau đó restart:

```bash
pm2 restart discord-service --update-env
pm2 save
```

Nếu chạy local để test, thêm redirect này trong Discord Developer Portal:

```text
http://localhost:3000/auth/discord/callback
```

và đặt `DISCORD_REDIRECT_URI=http://localhost:3000/auth/discord/callback`.

## Bảo mật

Form đặt hàng không thu mật khẩu, token, mã 2FA hoặc thông tin đăng nhập nhạy cảm. Dữ liệu đơn hàng được lưu tại `data/orders.json`.
