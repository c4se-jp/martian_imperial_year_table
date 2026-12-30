# Google Cloud 初期設定の IaC 管理範圍

## 決定

Google Cloud のリソースは責務ごとに分けて OpenTofu で管理する。旣存の本番資源は新しい state に作り直さず、移行時は專用 stack へ旣存資源を import し、no-op plan を確認してから管理を引き繼ぐ。

| stack・設定                                  | 管理する對象                                                                                                                                                                            | 適用方法                                                                                                                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `infra/google` の旣存 state                  | Artifact Registry、Cloud Run、Monitoring、SLO 集約 Job・Scheduler と、それらに必要な API 有效化                                                                                         | 旣存 state を繼續利用。image 以外の plan は本番 deploy workflow で拒否し、インフラ變更は個別 plan を確認して手動適用                                                     |
| `infra/google/foundation` の新しい專用 state | Firebase Hosting site と獨自 domain の設定、Hosting・WIF/IAM に必要な API 有效化、GitHub OIDC の Workload Identity Federation、專用 deploy service account、その account に限定した權限（目標scope。現行sourceではArtifact Registry tag付替custom role/bindingのみ實裝） | 旣存の private state bucket に重複しない專用 prefixを用意し、認可された operator がimport・planを確認して手動適用。tag roleは `foundation/artifact-registry-tag-iam` prefixで管理する。通常のproduction deploy workflowからは實行しない |
| `infra/aws/dns`（引き繼ぎ後）                | Route 53 の本番 A・AAAA と Firebase / Google site verification TXT record                                                                                                               | DNS handoff 手順に從って旣存 record を import し、別の AWS operator が管理                                                                                               |
| GitHub `production` environment              | WIF provider 名・deploy service account 名など workflow の參照値、および旣存の通知先・任意の browser 計測用 secret                                                                      | GitHub environment の設定として管理。credential や token を repository に保存しない                                                                                      |
| repository の `firebase.json`                | Hosting の配信 directory、headers、redirects、rewrites、ignore                                                                                                                          | version control で變更をレビューし、GitHub Actions が UI artifact を deploy                                                                                              |

Firebase Hosting の site に對する custom domain 設定は Google Cloud 側で管理するが、DNS record は `infra/aws/dns` だけが所有する。Firebase stack から DNS record を作成・變更・削除せず、旣存の所有權確認 TXT と Google site verification TXT を保持する。同じ owner name / type の TXT がある場合は record set 全體を保全する。

Route 53 record の `infra/aws/dns` への移行は未實施であり、この表は目標とする管理先を示す。移行までは旣存の live record を維持し、舊 CDK record の安全な detach と no-op import が確認されるまで DNS を變更しない。

API は IaC で明示的に有效化し、API ごとに一つの stack だけを所有者にする。runtime stack は `artifactregistry.googleapis.com`、`run.googleapis.com`、`monitoring.googleapis.com`、`cloudscheduler.googleapis.com` を擔當する。foundation stack は `firebase.googleapis.com`、`firebasehosting.googleapis.com`、`iam.googleapis.com`、`iamcredentials.googleapis.com`、`sts.googleapis.com`、`serviceusage.googleapis.com`、`cloudresourcemanager.googleapis.com` を擔當する。現行 source で `google_project_service` として明示的に管理してゐるのは Cloud Scheduler API だけであり、他の API の管理は未實施である。必要な service ID は採用する provider resource と實環境の API inventory に照らして初囘 plan 前に確定する。API resource は destroy 時に無效化しない設定にし、旣存利用への影響を plan で檢査する。

Workload Identity Federation は GitHub repository の ID、owner ID、main branch、`production` environment に信賴條件を限定する。deploy service account は專用とし、workflow が實行する state 讀み書き、image push、Cloud Run 更新、runtime service account の使用、Hosting deploy、plan の讀み取りに必要な權限だけを設定する。Artifact Registry Writerに加へ、保持tagの付替へに必要な `artifactregistry.tags.delete` のみを含むcustom roleをrepository単位で付與する。旣存 principal の一括置換や廣域 project role の追加は、この範圍に含めない。權限の實效性と必要性を確認できない binding は變更しない。

Google Cloud project の作成・削除、billing account、organization / folder policy、ユーザー個人の權限、公開 API の設計、Hosting の build artifact、production deploy はこの foundation stack の對象外とする。secret の値や實際の principal 割當詳細は public repository に記錄しない。

## 管理引き繼ぎの條件

1. 認可された operator が Firebase site・domain、enabled API、WIF pool/provider、deploy service account、IAM binding、Route 53 record を讀み取り inventory にする。identity-level 情報は非公開に保管する。
2. foundation state には旣存の private bucket を使ひ、他 stack と重複しない prefix を用意する。state の讀み書き權限、versioning、recovery 方法を確認する。state bucket 自體とその IAM は `infra/google/state-bucket` と認可された運用手順で管理し、必要なアクセスを確認できなければ新しい bucket を作らず停止する。
3. 旣存 Firebase site/domain と GCP identity resource は、所有權と provider resource 對應を確認してから個別に import する。適用 plan に site の置換、domain/DNS の變更、WIF trust 條件の擴大、豫期しない IAM 變更があれば停止する。
4. API enablement は旣存の有效狀態を讀み、disable または dependent service の變更を含まないことを確認する。API ごとの state owner を重複させない。
5. no-op plan と GitHub OIDC の認證・讀み取り權限を確認してから管理を引き繼ぐ。引き繼ぎまでは旣存の手動管理を維持し、DNS や production resource を變更しない。

この決定では production resource、DNS、IAM、state を變更してゐない。實際の inventory、import、plan、apply は別作業としてレビューする。
