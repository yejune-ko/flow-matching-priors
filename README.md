# How Do Priors Shape Flow Matching?

평균과 공분산이 같은 두 prior에서 같은 target으로 이동할 때, 출발 분포의 모양은 중간 속도장의 불확실성을 어떻게 바꾸며, 그 변화는 Flow Matching 모델의 예측 오차와 어떤 관계를 갖는가?

[웹 시연](https://yejune-ko.github.io/flow-matching-priors/) · [MLP 노트북을 Colab에서 열기](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/main/experiments/03_compare_learned_errors.ipynb)

## 세 장면과 실험 코드

| 장면 | 코드와 실행 환경 | 생성 경로 |
|---|---|---|
| 한 시간 슬라이더로 Gaussian과 GMM의 산점도를 비교한다. | [01_compare_priors.py](experiments/01_compare_priors.py) · 로컬 CPU | `data/prior_comparison/` |
| 분산 차이 지도에서 점을 선택하고 component pair의 posterior와 velocity를 확인한다. | [02_inspect_local_variance.py](experiments/02_inspect_local_variance.py) · 로컬 CPU | `data/local_variance/` |
| 같은 점에서 CFM과 oracle baseline의 오차를 열고 held-out 표본과 비교한다. | [03_compare_learned_errors.ipynb](experiments/03_compare_learned_errors.ipynb) · Colab GPU 권장 | `data/learned_errors/` |

### 1. Prior 비교

표준 Gaussian과 2-component GMM의 mean은 모두 0이고 covariance는 모두 $I_2$이다. GMM의 중심은 $(\pm 0.8,0)$이다. 두 prior는 같은 target GMM을 사용한다. Target 중심은 $(-1.6,-1.2)$, $(1.6,1.2)$이고 각 component의 가로 분산은 0.10, 0.40이다. 모든 2-component mixture의 가중치는 0.5씩이다.

각 prior에서 독립인 출발점 $X_0$과 도착점 $X_1$을 50,000쌍 추출한다. 두 prior에 같은 도착점 표본과 시간 표본을 배정한다. 웹은 각 prior의 첫 400쌍을 $X_t=(1-t)X_0+tX_1$으로 보간한다. 따라서 $t=1$에서는 두 패널에 같은 점이 표시된다.

### 2. 위치별 variance

개별 endpoint pair의 velocity는 $U=X_1-X_0$이다. Exact velocity $v^*(x,t)$는 $X_t=x$에서의 조건부 평균이고, $V(x,t)$는 같은 조건에서 $U$의 covariance trace이다. 지도는 $V_{\mathrm{GMM}}-V_{\mathrm{Gaussian}}$을 표시한다. 양수이면 그 위치에서 GMM prior의 velocity variance가 더 크다.

선택점의 표는 component pair별 posterior와 conditional mean velocity를 표시한다. Within-pair variance는 각 pair 내부의 분산을 posterior로 가중한 값이다. Between-pair variance는 pair별 평균 속도가 전체 평균에서 얼마나 떨어져 있는지 나타낸다. 두 값의 합이 $V$이다.

### 3. 예측과 학습 오차

CFM의 학습 label은 $U$, oracle baseline의 label은 $v^*(X_t,t)$이다. 두 모델은 같은 초기 가중치와 minibatch 순서를 사용한다. 두 prior, 두 학습 목표, 세 seed로 총 12개 MLP를 학습한다. 모든 모델을 exact velocity에 대한 squared error로 평가한다.

오차 지도는 2번과 같은 격자에서 계산한다. Held-out 통계는 학습에서 제외한 마지막 10,000쌍을 각 시간에서 보간해 계산한다. 상위 20% overlap은 variance 상위 20% 표본 중 error도 상위 20%인 비율이다. 두 순위가 독립이면 기준값은 약 20%이다. Variance가 일정한 끝점에서는 이 비율을 정의하지 않는다.

## 실행

Python 3와 NumPy를 사용한다. 저장소 루트에서 아래 명령으로 두 CPU 파트의 데이터를 생성하고 웹을 연다.

```sh
python -m pip install numpy
python experiments/01_compare_priors.py
python experiments/02_inspect_local_variance.py
python -m http.server 8000 --bind 127.0.0.1
```

브라우저에서 [로컬 시연](http://localhost:8000)을 연다. 저장소에 게시된 데이터가 있으면 서버만 실행해도 된다.

MLP는 위 Colab 링크에서 GPU 런타임을 선택하고 **모두 실행**한다. 노트북은 GitHub `main`의 Python 코드와 CPU 산출물을 읽으므로 실험 조건을 바꾼 경우에는 두 스크립트를 다시 실행하고 변경된 코드와 데이터를 먼저 GitHub에 올린다. 마지막 셀은 Colab 보안 비밀 `FLOW_MATCHING_GITHUB_TOKEN`을 사용해 학습 결과를 게시한다. 토큰은 이 저장소의 **Contents → Read and write** 권한을 사용하며, 새 노트북에서 **노트북 액세스**를 켠다.
