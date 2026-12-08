# Flow Matching에서의 prior 비교

평균과 공분산이 같은 Gaussian prior와 GMM prior를 동일한 target에 연결한다. **같은 위치에서 Gaussian의 두 component pair와 GMM의 네 component pair는 어떤 방향으로 움직이며, 이 속도들은 어떻게 하나의 marginal velocity를 만드는가?** 각 위치의 속도 분산과 학습 오차도 함께 비교한다. [웹 시연](https://yejune-ko.github.io/flow-matching-priors/)

## 웹 시연

**Prior / Flow**는 흰 배경과 짙은 글씨를 기본으로, 각 실험에서 의미가 다른 영역과 벡터를 선명한 색으로 구분하는 스크롤형 실험 페이지다. 상단 목차로 각 실험에 바로 이동할 수 있다. 세 실험의 시간 슬라이더와 재생 버튼은 같은 시각을 공유한다.

1. **분포의 변화** — 두 prior의 보간 분포를 3D 확률 밀도로 비교한다. 시간과 회전은 동기화되며, 두 그래프는 모든 시점에서 동일한 x₁, x₂, z축 범위를 사용한다. 드래그하거나 입체/위/옆 버튼으로 시점을 바꾸고 등고선을 켜거나 끈다. 2D 표본으로 전환하면 같은 target 표본을 공유하는 기존 산점도를 확인할 수 있다. 밀도는 독립 Gaussian mixture의 선형 보간 평균과 공분산으로 해석적으로 계산한다.
2. **속도의 방향과 분산** — Gaussian과 GMM의 속도 분산을 별도 지도로 나란히 비교한다. 두 지도는 모든 시점에 같은 회색 계열과 0–12 범위를 사용한다. 어느 지도에서든 마우스를 움직이면 두 지도에 같은 위치의 조건부 평균 속도 화살표가 표시된다. 화살표 길이는 원래 조건부 속도의 크기를 나타내고, 진하기와 굵기는 해당 component pair의 posterior를 나타낸다. 검정 점선 화살표는 posterior 가중 평균인 marginal velocity다. 모든 벡터에 같은 길이 배율을 적용하며, 격자 경계 밖으로 이어지는 벡터는 겹화살촉으로 표시한다. 클릭 없이 위치를 탐색하며, 터치와 방향키로도 조작할 수 있다.
3. **분산과 오차의 겹침** — Gaussian과 GMM 각각의 공간 지도에 높은 분산 영역(보라), 큰 오차 영역(주황), 겹치는 영역(짙은 색)을 표시한다. CFM과 Oracle을 전환할 수 있다. 밀도는 분석할 주요 분포 영역을 정하는 데만 사용하고, 그 안의 위치는 같은 비중으로 센다. 각 지도에는 높은 분산 영역 중 오차도 큰 위치의 비율을 표시한다.

홈페이지는 그래프와 조작에 필요한 설명만 표시한다. 분포 파라미터, 수식과 학습 조건은 아래 문서와 실험 코드에서 확인할 수 있다. 분포 그림은 독립 endpoint의 선형 보간이며, 학습된 velocity field의 ODE 궤적은 아니다.

## 실험 설계

Gaussian prior는 $N(0,I)$이다. GMM prior의 두 성분은 가중치가 같고 중심은 $m=(0.54,-0.72)^\top$와 $-m$이다. 각 성분의 covariance $I-mm^\top$에 성분 중심 사이의 covariance $mm^\top$를 더하면 전체 covariance가 $I$가 된다. 공통 target은 중심이 $(-1.36,-1.02)$와 $(1.36,1.02)$이고 두 성분의 가중치가 같은 GMM이다. Target 전체의 평균 0, 가로·세로 분산 2.81과 1.69, 두 좌표의 covariance 1.92는 기존 실험 설계와 같다. [분포 파라미터와 표본 설정](data/prior_comparison/setup.json)

GMM prior의 두 중심을 잇는 축과 target의 두 중심을 잇는 축은 직교한다. Source 성분 두 개와 target 성분 두 개를 조합하면 네 pair가 생긴다. 분포와 예시점은 MLP 학습 전에 위치 밀도, 네 pair의 posterior, 가중 속도의 크기와 방향을 기준으로 선택했다.

독립적으로 추출한 endpoint $X_0$와 $X_1$ 사이에서 $X_t=(1-t)X_0+tX_1$, 표본 속도는 $U=X_1-X_0$이다. $(x,t)$에서 각 성분 조합 $k$의 posterior를 $r_k$, 그 조합의 조건부 평균 속도를 $b_k$라 두면 **marginal velocity**는 $v^*(x,t)=\sum_k r_k b_k$이다.

**상쇄율** $C=1-\|v^*\|/\sum_k r_k\|b_k\|$은 기여 벡터를 합칠 때 전체 길이에서 상쇄된 비율이다. 화살표가 모두 같은 방향이면 0%, 완전히 상쇄되면 100%이다. **국소 분산** $V(x,t)$는 $X_t=x$일 때 개별 속도의 제곱 편차 $\|U-v^*\|^2$를 평균한 값이다. 분산에는 각 pair 안에 남는 분산과 pair들의 평균 속도 차이가 모두 기여한다.

| 학습 모델 | 회귀에 사용하는 label | 평가 기준 |
| --- | --- | --- |
| CFM | endpoint pair의 속도 $U$ | exact velocity에 대한 제곱 오차 |
| Oracle baseline | 닫힌 형태로 계산한 $v^*(x,t)$ | exact velocity에 대한 제곱 오차 |

같은 prior와 seed에서 두 모델은 MLP 구조, 초기 가중치, 학습 표본, minibatch 순서를 공유한다. prior 2종 × 학습 목표 2종 × seed 3개로 총 12개 모델을 학습한다. 학습 오차 지도는 격자점마다 세 seed의 제곱 오차를 평균한다. Held-out 통계는 시점마다 학습에서 제외한 endpoint pair 10,000개로 계산한다.

Oracle baseline도 exact velocity를 정답으로 학습하는 MLP이므로 예측 오차가 남는다. $t=0,1$에서는 국소 분산이 위치에 따라 변하지 않아 순위 기반 통계와 분위별 오차를 정의하지 않는다. 다른 시점에서도 분산 값의 동률로 특정 분위 구간이 비어 있을 수 있다. 웹에서는 정의되지 않거나 비어 있는 값을 `—`로 표시한다. 이 실험의 분산과 오차 사이의 관계가 인과관계나 일반적인 prior의 우열을 뜻하지는 않는다.

## 공간 겹침 지도의 기준

세 번째 웹 실험은 격자 위치에서 **분산이 큰 영역과 학습 오차가 큰 영역의 공간적 겹침**을 비교한다.

- **분석 영역:** 각 prior와 시점에서 density가 높은 격자점부터 모아, 저장된 격자 내 density 합의 95% 이상을 포함하는 영역을 선택한다. 경계에서 density가 같은 점은 함께 포함한다. 이는 유한한 표시 범위 안에서 정규화한 확률질량 기준이다.
- **위치별 동일 비중:** 분석 영역 안에서는 density로 다시 가중하지 않는다. 각 격자점을 같은 비중으로 두고 분산과 오차 각각의 80번째 percentile을 구한다. 그 기준보다 큰 값을 상위 영역으로 표시한다. 동률과 격자 개수 때문에 정확히 20%의 점이 선택되지 않을 수 있다.
- **겹침:** 높은 분산 영역의 격자점 중 큰 오차 영역에도 속하는 점의 비율이다. 두 영역을 합친 전체 면적을 분모로 쓰는 IoU와는 다르다.
- **오차:** 기존 저장 결과에서 격자점별 세 seed의 제곱 오차를 평균한 지도를 사용한다. 각 seed의 overlap을 먼저 구해 평균한 기존 held-out 지표와는 다른 계산이다.
- **일정한 분산:** t=0,1에서는 분산이 위치에 따라 달라지지 않으므로 상위 분산 영역과 겹침 비율을 정의하지 않고 `—`로 표시한다.

이 기준은 극저밀도 꼬리의 극단값을 제외하면서, 주요 분포 영역 내부의 공간적 겹침을 보려는 설정이다. Prior마다 분석 영역이 다르므로 이 비율을 전체 prior의 우열로 해석하지 않는다. 분포·학습 데이터는 변경하지 않았다.

## 관측 결과

**$t=0.60$, 위치 $(0,-0.125)$에서 GMM의 네 pair가 동시에 기여한다.** 아래 비중은 각 기여 벡터의 길이 $r_k\|b_k\|$를 네 길이의 합으로 나눈 값이다. $S$는 source, $T$는 target 성분이다. [해당 시점의 posterior와 속도](data/local_variance/frames/12.json)

| Pair | Posterior | 조건부 평균 속도 $(b_x,b_y)$ | 가중 속도 크기의 비중 |
| --- | ---: | ---: | ---: |
| S1 → T1 | 35.1% | (−1.464, 0.133) | 33.9% |
| S1 → T2 | 25.1% | (0.275, 1.520) | 25.5% |
| S2 → T1 | 21.7% | (−0.070, −1.489) | 21.2% |
| S2 → T2 | 18.1% | (1.565, −0.412) | 19.3% |

- GMM의 네 화살표는 각각 왼쪽·위·아래·오른쪽을 향한다. S1 → T1과 S2 → T2 사이의 각도는 **170.4°**, S1 → T2와 S2 → T1 사이는 **172.4°**이다. 네 기여를 더한 marginal velocity는 $(-0.177,0.031)$, 상쇄율은 **88.2%**이다. 같은 좌표에서 Gaussian은 대각선을 따라 두 화살표가 **178.8°**로 마주 본다. 상쇄율은 **85.6%**로 비슷하지만 평균 속도를 구성하는 방향의 수가 다르다. [같은 좌표의 두 prior](data/local_variance/frames/12.json)
- 좌표 $(0,-0.125)$를 유지하고 시간을 바꾸면 GMM의 네 방향도 달라진다. 네 화살표 중 가장 가까운 두 방향의 각도는 $t=0.10$에서 **7.6°**, $t=0.60$에서 **77.9°**, $t=0.90$에서 **15.7°**이다. [시점별 속도 벡터](data/local_variance/frames/)
- $t=0.60$에서 좌표를 $(-1.375,-0.375)$로 옮기면 GMM의 S2 → T1 한 pair가 posterior의 **96.2%**, 가중 속도 크기의 **96.2%**를 차지한다. 상쇄율은 **1.9%**이다. 두 예시점 모두 각 prior의 위치 밀도가 그 시점 최대 밀도의 50%를 넘는다. [예시점 좌표](data/local_variance/index.json) · [위치 밀도와 속도](data/local_variance/frames/12.json)
- GMM의 CFM 제곱 오차는 네 pair가 대립하는 점에서 **0.00278**, 한 pair가 우세한 점에서 **0.01186**이다. 이 두 위치에서는 상쇄가 강한 쪽의 모델 오차가 더 작다. [같은 시점의 오차 지도](data/learned_errors/frames/12.json.gz)
- GMM prior에서 **분산 상위 20% 표본 중 CFM 오차도 상위 20%인 비율**은 $t=0.50$에서 4.4%, $t=0.80$에서 14.8%이다. 두 순위가 독립일 때의 기준값은 20%이다. [Held-out 통계](data/learned_errors/index.json)
- 21개 시점의 held-out 평균 제곱 오차를 같은 비중으로 평균하면, Gaussian prior에서 CFM은 0.01977, oracle baseline은 0.00065이다. GMM prior에서는 각각 0.02281, 0.00100이다. [모델별 평가값](data/learned_errors/index.json)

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
