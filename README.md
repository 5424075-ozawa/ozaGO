# ozaGO

仮想道路上のタクシー配車・運行シミュレーター。

## ローカル起動

Docker Compose と Node.js 22.12以降が必要です。

```sh
docker compose up -d --wait
npm install
```

新しいDBでは、以下の3本で道路テーブルと配車デモ用の道路網を作ります。以前の仮想道路を登録済みなら、A〜Eがあることを確認して `06_town_network.sql` を適用します。

```sh
docker compose exec -T db psql -X -U ozago -d ozago < db/01_map.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/02_demo_roads.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/06_town_network.sql
```

別々のターミナルで `npm run dev:api` と `npm run dev` を実行します。ブラウザで [http://127.0.0.1:5173](http://127.0.0.1:5173) を開き、データベース接続が「接続済み」と表示されることを確認します。

地図はホイール・ピンチ・画面の拡大縮小ボタンで拡大縮小できます。拡大後はドラッグで移動し、「全体表示」で元に戻せます。

既定のDB接続先は `127.0.0.1:55433`、APIポートは `3001` です。変更する場合は `.env.example` を `.env` にコピーし、`DATABASE_URL` または `API_PORT` を設定します。Compose側のDBポートを変える場合は `OZAGO_DB_PORT` も設定します。

- [実装フロー](docs/ozaGO_実装フロー.md)
- [実装引き継ぎ仕様書](docs/ozaGO_実装引き継ぎ仕様書.md)
