# ozaGO

仮想道路上のタクシー配車・運行シミュレーター。

## ローカル起動

Docker Compose と Node.js 22.12以降が必要です。

```sh
docker compose up -d --wait
npm install
```

新しいDBでは、次のSQLを順に適用して道路網を作ります。既存DBでは、まだ適用していないSQLから実行します。

```sh
docker compose exec -T db psql -X -U ozago -d ozago < db/01_map.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/02_demo_roads.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/06_town_network.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/07_outer_districts.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/08_neighborhood_streets.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/09_arterial_blocks.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/10_vehicles.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/11_users_and_assignments.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/12_fare_rules.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/13_dispatch.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/14_trips.sql
docker compose exec -T db psql -X -U ozago -d ozago < db/15_fares.sql
```

別々のターミナルで `npm run dev:api` と `npm run dev` を実行します。ブラウザで [http://127.0.0.1:5173](http://127.0.0.1:5173) を開き、ホームで利用者を選びます。地図用APIもこの選択で開始したセッションを使います。

ローカルデモの利用者は乗客 `P01`・`P02`、ドライバー `D01`・`D02`、運行管理者 `M01`、開発者 `DEV` です。D01はV01、D02はV02の空車／回送を切り替えられます。DBの接続状態は開発者画面で確認できます。

乗客画面では、地図の道路上で乗車地点と目的地を選ぶと、ルート・走行距離・概算運賃を確認できます。初期料金は基本400円＋200円/kmです。

配車を試すには、別のブラウザプロファイルやシークレットウィンドウでドライバーとして入り、担当車両を空車に切り替えます。乗客画面でその車両の近くを乗車地点に指定して配車を依頼すると、ドライバー画面に10秒間のオファーが届きます。承諾すると、車両が迎車経路を走って乗車地点に停車します。ドライバー画面で「乗車を確定」を押すと、目的地まで走って停車します。乗客と担当ドライバーの両画面で進行状況と走行経路を確認できます。目的地で「降車を確定」を押すと、実車距離から運賃を確定し、車両は空車に戻ります。

地図はホイール・ピンチ・画面の拡大縮小ボタンで拡大縮小できます。拡大後はドラッグで移動し、「全体表示」で元に戻せます。

初回のデモ車両は中心街のA–BにV01、外周道路のRING-01–RING-02にV02を配置します。どちらも道路の開始位置から25%の位置です。APIを起動すると、回送・空車の全有効車両が仮想時間の30km/hで走行します。全体地図でも動きを確認しやすいよう、走行デモの時間は現実の8倍で進みます。車両ごとに交差点で接続道路をランダムに選び、行き止まりで折り返します。画面は約0.5秒ごとに車両位置を更新します。

既定のDB接続先は `127.0.0.1:55433`、APIポートは `3001` です。変更する場合は `.env.example` を `.env` にコピーし、`DATABASE_URL` または `API_PORT` を設定します。Compose側のDBポートを変える場合は `OZAGO_DB_PORT` も設定します。

- [実装フロー](docs/ozaGO_実装フロー.md)
- [実装引き継ぎ仕様書](docs/ozaGO_実装引き継ぎ仕様書.md)
