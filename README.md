# Flow Matching에서의 prior 비교

평균과 공분산이 같은 두 prior에서 출발해 동일한 target으로 이동할 때, **어느 위치에서 속도의 불확실성이 달라지는가? 그 위치에서 학습 오차도 커지는가?** 2차원 Gaussian과 두 성분 GMM을 비교한다. [웹 시연](https://yejune-ko.github.io/flow-matching-priors/)

## 웹 시연

**Prior / Flow**는 스크롤을 내려 세 실험과 관측 결과를 순서대로 읽는 페이지다. 상단 목차로 각 실험에 바로 이동할 수 있다. 각 실험의 시간 슬라이더와 재생 버튼은 같은 시각을 공유하고, 국소 분산과 학습 오차의 지도는 선택한 좌표도 공유한다.

1. **분포의 변화** — 시간 슬라이더를 움직이거나 재생한다. 두 산점도는 같은 target 표본을 사용한다. 각 점은 prior 표본과 target 표본을 잇는 직선 위에서 움직인다. 밀도 등고선을 켜거나 끄고, 아래에서 정확한 분포 파라미터를 펼쳐 볼 수 있다.
2. **속도의 불확실성** — 두 prior의 분산과 차이 `ΔV`를 함께 비교한다. 지도를 클릭하거나 방향키로 좌표를 선택한다. `ΔV < 0`과 `ΔV > 0` 버튼은 같은 시각에 부호가 바뀌는 두 지점을 연다. 선택점의 전체 분산을 pair 내부와 pair 사이의 기여로 나누고, 상세 설명을 펼쳐 component pair의 posterior와 평균 속도를 확인한다. 지표 메뉴에서는 밀도와 marginal velocity, target posterior entropy도 볼 수 있다.
3. **학습의 오차** — 앞에서 선택한 시각과 좌표에서 conditional variance, CFM 오차, oracle baseline 오차를 바로 비교한다. Gaussian과 GMM prior를 전환하고, 아래의 held-out 통계에서 평균 제곱 오차, 상위 20% overlap, Spearman 상관, variance 분위별 오차, 평균 variance, seed별 학습 곡선을 확인한다.

페이지 아래의 **관측 결과**에서 해당 조건의 지도로 다시 이동할 수 있다. **비교의 조건**에는 학습 설정, 평가 데이터와 실험 코드 링크가 있다. 산점도의 움직임은 학습용 endpoint의 선형 보간이며, 학습된 velocity field의 ODE 궤적은 아니다.

## 실험 설계

Gaussian prior는 $N(0,I)$이다. GMM prior는 중심이 $(-0.8,0)$과 $(0.8,0)$이고 가중치가 같은 두 성분을 갖는다. 각 성분의 covariance는 $\mathrm{diag}(0.36,1)$이므로 전체 GMM의 covariance도 $I$이다. 공통 target은 중심이 $(-1.6,-1.2)$와 $(1.6,1.2)$이고 두 성분의 covariance가 다른 GMM이다. [분포 파라미터와 표본 설정](data/prior_comparison/setup.json)

독립적으로 추출한 endpoint $X_0$와 $X_1$ 사이에서 $X_t=(1-t)X_0+tX_1$, 표본 속도는 $U=X_1-X_0$이다. 같은 $(x,t)$를 지나는 endpoint pair가 여럿이므로, 그 점의 **exact velocity** $v^*(x,t)$는 $U$의 조건부 평균이다. **국소 분산** $V(x,t)$는 $X_t=x$일 때 $\|U-v^*(x,t)\|^2$의 조건부 평균이다. 지도에 표시하는 $\Delta V=V_{\mathrm{GMM}}-V_{\mathrm{Gaussian}}$가 양수인 곳에서는 GMM prior의 속도 분산이 더 크다.

| 학습 모델 | 회귀에 사용하는 label | 평가 기준 |
| --- | --- | --- |
| CFM | endpoint pair의 속도 $U$ | exact velocity에 대한 제곱 오차 |
| Oracle baseline | 닫힌 형태로 계산한 $v^*(x,t)$ | exact velocity에 대한 제곱 오차 |

두 모델은 같은 MLP 구조, 초기 가중치, 학습 표본, minibatch 순서를 사용한다. prior 2종 × 학습 목표 2종 × seed 3개로 총 12개 모델을 학습한다. 각 지도는 격자점마다 세 seed의 제곱 오차를 평균한다. Held-out 통계는 시점마다 학습에서 제외한 endpoint pair 10,000개로 계산한다.

Oracle baseline도 exact velocity를 정답으로 학습하는 MLP이므로 예측 오차가 남는다. $t=0,1$에서는 국소 분산이 위치에 따라 변하지 않아 순위 기반 통계와 분위별 오차를 정의하지 않는다. 웹에서는 해당 값을 `—`로 표시한다. 이 실험의 분산과 오차 사이의 관계가 인과관계나 일반적인 prior의 우열을 뜻하지는 않는다.

## 관측 결과

- $t=0.30$에서 $(-1.25,-0.625)$의 $\Delta V$는 $-0.687$, $(-0.375,-0.625)$에서는 $+1.738$이다. 같은 시각에도 위치에 따라 어느 prior의 속도가 더 불확실한지 달라진다. [해당 시점의 격자값](data/local_variance/frames/06.json)
- GMM prior에서 **분산 상위 20% 표본 중 CFM 오차도 상위 20%인 비율**은 $t=0.50$에서 51.1%, $t=0.80$에서 1.5%이다. 두 순위가 독립일 때의 기준값은 20%이다. 높은 분산과 높은 오차가 겹치는 정도는 시점에 따라 달라진다. [Held-out 통계](data/learned_errors/index.json)
- 21개 시점의 held-out 평균 제곱 오차를 같은 비중으로 평균하면, Gaussian prior에서 CFM은 0.03790, oracle baseline은 0.00152이다. GMM prior에서는 각각 0.05477, 0.00347이다. [모델별 평가값](data/learned_errors/index.json)

## 로컬 실행

저장된 결과로 웹을 열려면 저장소 루트에서 다음 명령을 실행한 뒤 [로컬 시연](http://127.0.0.1:8000/)에 접속한다.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

결과를 다시 생성하려면 Python 환경에 NumPy, SciPy, PyTorch를 설치하고 세 스크립트를 순서대로 실행한다. 아래 명령은 CPU에서 학습한다.

```sh
python -m pip install numpy scipy torch
python experiments/01_compare_priors.py
python experiments/02_inspect_local_variance.py
python experiments/03_compare_learned_errors.py --device cpu
```

| 생성 코드 | 산출물 |
| --- | --- |
| [01_compare_priors.py](experiments/01_compare_priors.py) | 분포 설정, endpoint 표본, 시연용 산점도 표본 · [prior_comparison](data/prior_comparison/) |
| [02_inspect_local_variance.py](experiments/02_inspect_local_variance.py) | 21개 시점의 65 × 65 격자에 계산한 밀도, 속도, 분산, component posterior · [local_variance](data/local_variance/) |
| [03_compare_learned_errors.py](experiments/03_compare_learned_errors.py) | 학습 가중치, 격자별 오차, held-out 통계, 학습 곡선 · [learned_errors](data/learned_errors/) |

## 참고 문헌

Yaron Lipman, Ricky T. Q. Chen, Heli Ben-Hamu, Maximilian Nickel, Matt Le. [Flow Matching for Generative Modeling](https://arxiv.org/abs/2210.02747), ICLR 2023.
