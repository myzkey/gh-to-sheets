# GitHub Issues to Google Sheets Sync

GitHubのIssue一覧をGoogle Sheetsに定期的に同期するGoogle Apps Scriptツール。

## セットアップ

### 1. Google Apps Scriptプロジェクトの作成

方法1: 既存のプロジェクトを使用

```bash
# 既存のGoogle Apps ScriptプロジェクトIDを.clasp.jsonに設定
```

方法2: 新規作成

```bash
# claspにログイン（初回のみ）
pnpm clasp login

# 新規プロジェクトを作成
pnpm clasp create --title "GitHub to Sheets" --type standalone
```

### 2. ローカル環境のセットアップ

```bash
# 依存関係のインストール
pnpm install

# 環境変数ファイルを作成
cp .env.example .env

# .envファイルを編集して以下を設定:
# - GITHUB_TOKEN: GitHubのPersonal Access Token (repo権限が必要)
# - GITHUB_OWNER: GitHubリポジトリのオーナー名
# - GITHUB_REPO: GitHubリポジトリ名
# - SPREADSHEET_ID: Google SheetsのID
```

### 3. デプロイ（推奨方法）

```bash
# 対話式デプロイスクリプトを実行
pnpm deploy

# このスクリプトは以下を行います:
# 1. .envファイルの検証
# 2. TypeScriptのビルド
# 3. Google Apps Scriptへのプッシュ
# 4. 環境変数設定用のコードを生成
```

デプロイ後、表示される設定コードをGoogle Apps Scriptエディタで実行してください。

### 5. 接続テスト

```javascript
testConnection()
```

### 6. 定期実行の設定

```javascript
createTriggers()
```

これで15分ごとに自動同期が開始されます。

## 手動実行

```javascript
syncIssues()
```

## スプレッドシートの形式

以下の列が自動的に作成されます:

| number | title | state | labels | assignees | author | comments | milestone | created_at | updated_at | url |
| ------ | ----- | ----- | ------ | --------- | ------ | -------- | --------- | ---------- | ---------- | --- |

## 注意事項

- GitHub APIのレート制限: 5000 req/h
- PRは自動的に除外されます
- 差分同期により、前回同期以降の変更のみを取得
- `SINCE_ISO`プロパティに最終同期時刻を保存

## 開発

```bash
# TypeScriptファイルの監視ビルド
pnpm watch

# ビルド
pnpm build

# 対話式デプロイ（環境変数設定コード生成付き）
pnpm deploy

# クイックデプロイ（ビルド＆プッシュのみ）
pnpm deploy:quick

# Apps Scriptエディタを開く
pnpm open
```

## npm scripts

| コマンド            | 説明                                                         |
| ------------------- | ------------------------------------------------------------ |
| `pnpm build`        | TypeScriptをビルド                                           |
| `pnpm watch`        | ファイル変更を監視して自動ビルド                             |
| `pnpm deploy`       | 対話式デプロイ（.env検証、ビルド、プッシュ、設定コード生成） |
| `pnpm deploy:quick` | クイックデプロイ（ビルド＆プッシュのみ）                     |
| `pnpm open`         | Google Apps Scriptエディタを開く                             |
