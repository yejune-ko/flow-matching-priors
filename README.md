# How Do Priors Shape Flow Matching?

2차원 Gaussian prior와 2성분 GMM prior에서 조건부 속도 분산과 MLP의 속도 예측 오차를 비교한다. 두 prior의 평균과 전체 공분산은 같다. 공통 target은 가로 분산이 다른 두 성분을 대각선으로 배치한 GMM이다.

## 01 · 실험 조건

[Colab에서 01 실행 · v1](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/step01-v1/notebooks/01_experiment_setup.ipynb) · [노트북 소스](notebooks/01_experiment_setup.ipynb)

01은 출발점 $X_0$, 도착점 $X_1$, 시간 $t\sim U[0,1]$을 독립 추출한다. 입력 위치는 $X_t=(1-t)X_0+tX_1$, 속도 정답은 $U=X_1-X_0$이다. 시드는 2026이며, prior마다 50,000쌍을 생성한다. 분포 모수, 표본 생성, 이론값 검증, 산점도, 파일 저장은 모두 01에 포함한다.

## 데이터 목록

모든 실험 데이터와 그림은 Google Colab 호스팅 런타임에서 생성한다. 저장 경로는 `data/<생성 노트북 이름>/<산출물 버전>/`이다.

| 생성 노트북 | 소스 버전 | Colab 실행 후 저장 경로 | 파일 |
|---|---|---|---|
| `notebooks/01_experiment_setup.ipynb` | `step01-v1` | `data/01_experiment_setup/v1/` | `samples.npz` 표본, `checks.json` 검증 결과, `scatter.png` 산점도, `manifest.json` 생성 기록 |

`samples.npz`의 배열 이름은 `<prior>_<변수>` 형식이다. 각 prior(`gaussian`, `gmm`)의 출발점·도착점(`x0`, `x1`), 시간(`t`), 성분 번호(`source_id`, `target_id`)를 저장한다. 보간 위치와 속도는 저장된 표본에서 복원한다.

## 실행과 보관

1. 위 버전 링크에서 Colab CPU 런타임을 연결한 뒤 **런타임 → 모두 실행**을 선택한다.
2. 출력에서 `1단계 점검 통과`를 확인한다. Colab의 **파일** 패널에서 `/content/01_experiment_setup-v1.zip`을 내려받는다.
3. 저장소 루트에 ZIP을 풀면 데이터 목록의 경로가 생성된다. `manifest.json`에서 생성 노트북, 소스 버전, 설정, 실행 환경, 각 산출물의 SHA-256을 확인한다. Git에는 압축을 푼 산출물과 생성 기록을 함께 커밋한다.

후속 노트북이 기존 데이터를 사용하면 새 생성 기록에 입력 데이터의 경로와 SHA-256을 남긴다. 결과가 바뀌면 새 버전을 추가한다.
