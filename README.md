# How Do Priors Shape Flow Matching?

출발 분포(prior)가 바뀌면 같은 위치와 시간에서 가능한 속도의 분산이 어떻게 달라지는지 측정한다. 표준 Gaussian과 2성분 GMM의 평균과 전체 공분산은 각각 0과 단위행렬로 같게 둔다. 두 prior는 같은 target을 사용한다. Target은 왼쪽 아래와 오른쪽 위에 중심이 있고 가로 분산이 각각 0.10, 0.40인 2성분 GMM이다.

## 01~03 웹 시연

[Flow Matching Lab 열기](https://yejune-ko.github.io/flow-matching-priors/)

저장소 루트의 `index.html`이 진입점이다. 정적 서버에서 루트를 열면 브라우저가 01~03의 Colab 파일을 읽고 생성 기록의 SHA-256을 확인한다. 로컬에서는 저장소 루트에서 `python -m http.server 8000 --bind 127.0.0.1`을 실행하고 `http://localhost:8000`을 연다. HTTPS 또는 localhost를 사용하는 최신 브라우저가 필요하다.

- **속도장 탐색**은 두 prior의 시간, 선택점, 지표와 색 범위를 공유한다. 격자를 누르거나 포커스를 둔 뒤 방향키로 선택점을 옮긴다. 색은 선택 지표, 흰 화살표는 평균 속도이다. 아래 표와 벡터 그림은 같은 점에서 성분 쌍별 사후확률과 속도를 표시한다.
- **실험 설정**은 01의 표본 중 prior별 400쌍을 시간에 따라 보간한다. **검증 결과**는 02의 표본 검증과 03에서 분산 순서가 뒤집히는 두 위치를 연결한다.
- 시연은 01의 `samples.npz`, 02의 `checks.json`, 03의 `fields.npz`와 `grid.json` 등을 직접 읽는다. 04~06 완료 후 사용하는 웹 데이터 구성은 아래 ‘웹 연결’에 정리한다.

## Colab 실행 순서

처음에는 01부터 06까지 순서대로 실행한다. 각 노트북은 필요한 입력을 GitHub에서 받아 독립된 Colab 호스팅 런타임에서 실행한다. **앞 단계의 마지막 셀에 게시 링크 또는 ‘동일 산출물 게시 완료’가 표시된 뒤** 다음 노트북을 연다. 이미 게시된 단계는 건너뛸 수 있다.

| 노트북 | 런타임 | 입력 단계 | 역할과 주요 산출물 |
|---|---|---|---|
| [01 실험 조건](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/step01-v2/notebooks/01_experiment_setup.ipynb) | CPU | — | prior별 표본 50,000쌍을 생성한다. `samples.npz`, `checks.json`, `scatter.png` |
| [02 정확한 속도와 분산](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/colab-pipeline-v1/notebooks/02_exact_velocity.ipynb) | CPU | 01 | 정확한 속도·분산 함수를 정의하고 끝점의 이론값과 표본 잔차를 검증한다. `checks.json` |
| [03 시각화 격자](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/colab-pipeline-v1/notebooks/03_field_grid.ipynb) | CPU | 01, 02 | 공통 격자에서 밀도, 속도, 성분 쌍, 불확실성을 계산한다. `fields.npz`, `grid.json` |
| [04 MLP 학습](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/colab-pipeline-v1/notebooks/04_train_models.ipynb) | GPU 권장 · CPU 가능 | 01, 02 | 2개 prior × 2개 학습 목표 × 3개 시드로 학습한다. 가중치 12개(`.pt`), `history.json` |
| [05 오차 비교](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/colab-pipeline-v1/notebooks/05_compare_errors.ipynb) | CPU | 01~04 | 같은 위치의 오차, 시간 곡선, 시점별 불확실성 구간, 시드 간 차이를 계산한다. `errors.npz`, `comparison.json` |
| [06 웹 데이터 내보내기](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/colab-pipeline-v1/notebooks/06_web_export.ipynb) | CPU | 01, 03~05 | 웹 색인, endpoint 표본, 학습·비교 결과, prior·시점별 JSON 프레임을 생성한다. |

1. GitHub 세분화 토큰의 저장소를 `yejune-ko/flow-matching-priors`로 제한하고 **Contents → Read and write**를 지정한다. Colab 왼쪽 **보안 비밀**에 `FLOW_MATCHING_GITHUB_TOKEN`이라는 이름으로 한 번 저장한다. 게시할 각 노트북은 처음 열 때 해당 비밀의 **노트북 액세스**를 켠다. [GitHub 토큰 만들기](https://github.com/settings/personal-access-tokens/new?name=Colab+flow-matching-priors&target_name=yejune-ko&contents=write)
2. 표의 링크에서 **런타임 → 모두 실행**을 선택한다. 04는 GPU를 사용하면 학습 시간을 줄일 수 있다. 게시 인증이나 동시 푸시 오류가 발생하면 같은 런타임에서 마지막 게시 셀만 다시 실행한다.
3. 마지막 셀이 결과를 GitHub `main`에 한 커밋으로 올린다. PC에서는 `git pull --ff-only origin main`으로 새 결과를 받는다.

## 실험과 평가

01은 시드 2026으로 출발점 $X_0$, 도착점 $X_1$, 시간 $t\sim U[0,1]$을 독립 추출한다. 두 prior(`gaussian`, `gmm`) 각각의 `x0`, `x1`, `t`, `source_id`, `target_id`를 `<prior>_<변수>` 이름으로 저장한다. 모델 입력은 $(X_t,t)$이며 $X_t=(1-t)X_0+tX_1$이다.

02는 각 성분 쌍의 사후확률 $r_{ij}$와 조건부 평균 속도 $b_{ij}$로 정확한 속도 $v^*=\sum_{ij}r_{ij}b_{ij}$를 구한다. 전체 조건부 분산은 쌍 내부 분산과 쌍 평균 사이 분산의 합이다. Target 엔트로피는 $q_j=\sum_i r_{ij}$에 대해 $-\sum_j q_j\log q_j$로 계산한다. 03은 같은 공간 범위 $[-4,4]^2$의 $65\times65$ 격자와 0.05 간격의 21개 시점에서 두 prior를 평가한다.

04는 CFM 모델을 $U=X_1-X_0$에, 정확한 속도 모델을 $v^*(X_t,t)$에 맞춰 학습한다. 두 모델은 같은 초기 가중치, 학습 표본, 미니배치 순서와 갱신 횟수를 사용한다. 처음 40,000쌍에서 시드별로 32,768쌍을 뽑고 마지막 10,000쌍은 평가에 사용한다. 각 모델은 폭 128인 은닉층 3개, SiLU, Adam, 배치 512, 32에포크를 사용한다. 두 모델의 공통 평가 지표는 $\|v_\theta-v^*\|_2^2$의 표본 평균이다.

05의 시간 곡선은 각 시점의 분포에서 구한다. 같은 평가 endpoint를 해당 시점에서 보간하고 표본별 오차를 평균한다. 각 prior와 시점 안에서 조건부 분산을 5개 분위 구간으로 나눈다. 분산이 일정한 끝점은 구간·순위 통계를 `null`로 기록한다. 시드 요약에는 평균과 표본 표준편차를 기록한다.

## 산출물 경로와 출처

모든 실험 데이터, 모델, 그림, 웹 표시용 JSON은 해당 Colab 노트북에서 생성한다. 각 폴더의 `manifest.json`은 생성 노트북, 고정 소스 태그, 설정·시드, 실행 환경, 각 파일의 SHA-256을 기록한다. 02~06은 입력 파일과 입력 manifest의 경로·SHA-256도 기록한다.

| 생성 노트북 | 고정 소스 태그 | GitHub 게시 경로 |
|---|---|---|
| [01 소스](notebooks/01_experiment_setup.ipynb) | `step01-v2` | `data/01_experiment_setup/v2/` |
| [02 소스](notebooks/02_exact_velocity.ipynb) | `colab-pipeline-v1` | `data/02_exact_velocity/v1/` |
| [03 소스](notebooks/03_field_grid.ipynb) | `colab-pipeline-v1` | `data/03_field_grid/v1/` |
| [04 소스](notebooks/04_train_models.ipynb) | `colab-pipeline-v1` | `data/04_train_models/v1/` |
| [05 소스](notebooks/05_compare_errors.ipynb) | `colab-pipeline-v1` | `data/05_compare_errors/v1/` |
| [06 소스](notebooks/06_web_export.ipynb) | `colab-pipeline-v1` | `data/06_web_export/v1/` |

후속 노트북은 02의 해석식과 04의 모델 구조를 위 태그에서 읽는다. 각 단계는 입력 파일의 해시를 검증한다. 같은 버전에 같은 파일이 있으면 게시를 생략하고, 다른 결과가 있으면 중단한다. 실험 조건이나 게시 결과를 바꿀 때에는 해당 단계에 새 출력 버전과 소스 태그를 지정한다.

## 웹 연결

06은 전체 실험의 웹 데이터 색인을 `data/06_web_export/v1/index.json`에 생성한다. 색인의 모든 파일 경로는 색인 파일이 있는 폴더를 기준으로 한다. 06의 결과 폴더를 정적 사이트에 그대로 포함하면 브라우저에서 모든 데이터를 읽을 수 있다.

| 웹 화면 | 색인에서 읽을 항목 | 내용 |
|---|---|---|
| 실험 설정 | `setup` | prior·target 모수, prior별 400쌍의 출발점·도착점·성분 번호 |
| 정확한 속도의 형성 | `frames`, `pair_order` | 밀도, 정확한 속도, 선택한 점의 쌍별 사후확률과 평균 속도 |
| 불확실성과 학습 오차 | `frames`, `shared_limits`, `display_limits` | 전체·쌍 내부·쌍 사이 분산, target 엔트로피, 두 모델의 시드별·평균 오차 |
| 실험 결과 | `results` | 학습 곡선, 시간·분위별 평균 오차와 시드 변동, 불확실성과 오차의 순위 상관·상위 20% 일치율, 중간 시점 관찰값 |

`frames`에서 `prior`와 `time_index`가 일치하는 항목의 `path`를 읽는다. 각 프레임의 `fields`는 숫자 배열이다. 격자점 번호는 `i = iy * nx + ix`이고, `nx = index.axis.length`이다. 스칼라 분산은 `fields.variance[i]`, 속도 벡터는 `fields.velocity.slice(2*i, 2*i+2)`이다. 한 점의 쌍별 벡터는 `index.pair_order[prior]` 순서이며, 모든 필드의 점당 차원은 `index.field_tail_shapes[prior]`에 있다.

`shared_limits`는 전체 범위이다. `display_limits`는 각 프레임의 최대 밀도 1% 이상인 격자점에서 두 prior와 모든 시점을 합친 99백분위수를 색상 상한으로 사용한다. 두 모델의 오차는 같은 범위를 공유한다. 프레임의 원래 수치는 이 상한에서 잘리지 않는다.
