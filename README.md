# How Do Priors Shape Flow Matching?

평균과 공분산이 같은 Gaussian prior와 GMM prior를 세 가지 target에 연결한다. **두 prior × 세 target, 총 여섯 case**에서 조건부 속도, 국소 속도 분산, 학습 오차를 비교한다. [웹 시연](https://yejune-ko.github.io/flow-matching-priors/)

현재 데이터는 **수평으로 놓인 두 봉우리의 GMM prior**와 비대칭 target으로 36개 모델을 모두 다시 학습한 결과다. 분포 설정부터 학습 가중치, 평가 통계, 401개 시점의 재생 자료까지 [data/retrained](data/retrained/)에 함께 저장한다. [재학습 실행 기록](https://github.com/yejune-ko/flow-matching-priors/actions/runs/48241968157) · [재현 안내](RETRAIN.md)

상단 **Target** 선택기에서 **2-mode GMM**, **3-mode GMM**, **4-mode GMM**을 전환한다. 선택한 target은 세 실험에 함께 적용되며, 시간과 고정한 탐색 위치는 유지된다.

| Target | 성분 비중 | 모양 | Gaussian / GMM의 성분 연결 수 |
| --- | --- | --- | --- |
| [2-mode GMM](data/retrained/bimodal/prior_comparison/setup.json) | 65% · 35% | 크기와 기울기가 다른 두 군집 | 2 / 4 |
| [3-mode GMM](data/retrained/asymmetric3/prior_comparison/setup.json) | 55% · 30% · 15% | 넓은 주 군집과 방향·폭이 다른 작은 두 군집 | 3 / 6 |
| [4-mode GMM](data/retrained/asymmetric4/prior_comparison/setup.json) | 45% · 25% · 20% · 10% | 불규칙한 간격의 서로 다른 네 타원형 군집 | 4 / 8 |

## 웹 시연

1. **분포의 변화** — 독립 endpoint를 선형 보간한 분포를 3D 확률 밀도로 비교한다. 두 prior와 모든 target에서 좌표축·밀도 높이 범위를 공유한다. 회전, 등고선, 2D 표본 보기를 지원한다. 이 그림은 학습된 velocity field의 ODE 궤적이 아니다.
2. **속도의 방향과 분산** — 큰 현재 분포와 작은 출발·도착 그림에서 조건부 평균 경로를 확인하고, 옆의 분산 지도를 탐색한다. 마우스를 움직이면 두 prior의 선택 위치가 함께 바뀌고, 클릭하면 고정된다. 선택 위치를 바꿔도 배경 분포와 좌표축은 바뀌지 않는다. 분산 지도는 HDR95 안을 공통 **0–12 선형 눈금**으로 표시한다.
3. **분산과 오차의 겹침** — 높은 분산, 큰 학습 오차, 두 영역의 겹침을 평면 지도에 함께 표시한다. CFM과 Oracle을 전환할 수 있다. 밀도는 분석 영역을 정하는 데만 사용하고 그 안의 위치는 동일한 비중으로 센다.

02·03은 평면 지도이며, 모든 공간 좌표 범위는 ±4이다. 세 실험은 같은 시간과 재생 상태를 공유한다. 홈페이지에는 조작과 해석에 필요한 내용만 표시하며, 수식·학습 조건·재현 방법은 이 문서와 실험 코드에 둔다.

## 실험 설계

Gaussian prior는 $N(0,I)$이다. GMM prior는 가중치가 같은 두 성분으로, 중심은 **(−0.9, 0), (0.9, 0)**, 각 성분의 공분산은 **diag(0.19, 1)**이다. 따라서 두 prior 모두 전체 평균이 0, 공분산이 $I$이다.

세 target은 모두 성분의 비중·위치·공분산 크기·회전이 다르다. 각 target의 가중 평균을 빼고 좌표에 하나의 공통 배율을 적용해 전체 평균 0, 공분산 trace 4.5를 맞췄다. Whitening을 하지 않으므로 모양과 비등방성이 유지되며, 세 target의 전체 공분산 행렬이 같다는 뜻은 아니다. 정확한 생성 파라미터는 [target 문서](data/targets/README.md)와 [분포 생성 코드](experiments/01_compare_priors.py)에 있다.

각 target·prior에서 독립 endpoint pair 50,000개를 생성한다. 새 실험의 세 target은 prior별 출발 표본과 시간 표본을 공유하며, 각 target의 도착 표본은 두 prior가 공유한다. 출발·도착·시간에는 분리된 결정적 난수 stream을 사용한다. 이전 실험의 표본 배열을 재사용한 것이 아니라, 변경된 분포와 난수 stream으로 세 실험을 모두 다시 생성했다.

| 항목 | 설정 |
| --- | --- |
| 모델 수 | target 3종 × prior 2종 × objective 2종 × seed 3개 = 36개 |
| 모델 | 3→128→128→128→2 SiLU MLP |
| Seed | 2026, 2027, 2028 |
| 학습 표본 | 첫 40,000쌍에서 seed별 32,768쌍 선택 |
| Held-out 표본 | 마지막 10,000쌍 |
| 학습 | 32 epochs, batch 512, Adam, learning rate 0.001 |
| CFM label | endpoint pair의 속도 $U=X_1-X_0$ |
| Oracle label | 해석적으로 계산한 평균 속도 $v^*(x,t)$ |
| 평가 오차 | exact velocity에 대한 제곱 Euclidean 오차 |

같은 target·prior·seed의 CFM과 Oracle은 초기 가중치, 학습 부분집합, minibatch 순서를 공유한다. 격자 오차는 세 seed의 **제곱 오차를 평균**한 값이다. 평균 예측의 제곱 오차를 쓰지 않는다. Oracle도 정답 속도에 회귀하는 MLP이므로 근사 오차가 남는다. [학습·평가 코드](experiments/03_compare_learned_errors.py)

### 화살표의 의미

독립 endpoint의 선형 보간은 $X_t=(1-t)X_0+tX_1$이다. 위치 $x$에 도달했다는 조건 아래 각 source–target 성분 조합의 평균 속도를 $b_k$, 그 조합의 posterior를 $r_k$라 두면 전체 평균 속도는 $v^*(x,t)=\sum_k r_k b_k$이다.

각 조합의 조건부 평균 출발점과 도착점은 $x-tb_k$와 $x+(1-t)b_k$다. 따라서 화살표는 source와 target 성분의 중심을 단순히 잇는 방향과 다를 수 있다. 그림에서 ×는 성분 평균, 빈 점·채운 색 점은 조건부 평균 출발·도착점, 검정 점은 현재 위치다. 성분 연결의 퍼센트는 선택 위치의 posterior다. 조건부 평균 경로와 일정한 배율의 속도 화살표를 구분해 표시하며, 범위 밖 endpoint는 생략한다. [해석적 field 코드](experiments/02_inspect_local_variance.py)

## 공간 겹침의 기준

- **분석 영역:** density가 높은 격자점부터 모아, 표시 범위 내 density 합의 95% 이상을 포함하는 HDR95를 선택한다. 경계에서 density가 같은 점은 함께 포함한다. 이는 유한 격자 안에서 정규화한 질량 기준이다.
- **높은 분산·큰 오차:** HDR95 안의 각 위치를 동일하게 세고, 분산과 오차 각각의 80번째 percentile보다 큰 점을 선택한다. 동률 때문에 영역이 정확히 20%가 아닐 수 있다.
- **겹침:** 높은 분산 영역 중 큰 오차 영역에도 속하는 격자점의 비율이다. 두 영역의 합집합을 분모로 하는 IoU와 다르다.
- **양 끝 시점:** t=0,1에서는 분산이 위치에 따라 일정하므로 상위 분산 영역과 겹침 비율을 정의하지 않고 `—`로 표시한다.

밀도는 HDR95를 정하는 데만 사용한다. 그 안의 분산·오차 분위수와 겹침 비율에는 추가 밀도 가중치를 쓰지 않는다. 각 prior의 분석 영역은 서로 다를 수 있다. 원본 65×65 격자에서 통계를 계산하고, 화면의 보간·경계 처리는 표시만 부드럽게 한다. [공통 HDR95 코드](web/density-domain.js) · [겹침 계산](web/model-scene.js)

## 재학습 결과

아래 값과 홈페이지의 결과 표는 [새 결과 요약](data/retrained/summary.json)에서 가져온다. 각 셀은 **Gaussian prior → GMM prior** 순서다. 평균 분산·CFM 오차는 held-out 21개 시점의 평균이며, 공간 겹침은 양 끝을 제외한 19개 기준 시점의 평균이다.

| Target | 평균 분산 | CFM 제곱 오차 | CFM 공간 겹침 | Oracle 공간 겹침 |
| --- | ---: | ---: | ---: | ---: |
| 2-mode GMM | 3.948 → 3.759 | 0.0296 → 0.0570 | 30.8% → 27.6% | 30.5% → 30.8% |
| 3-mode GMM | 4.134 → 3.980 | 0.0537 → 0.0806 | 33.5% → 28.1% | 34.7% → 29.5% |
| 4-mode GMM | 4.240 → 4.113 | 0.0550 → 0.0742 | 25.7% → 24.6% | 26.5% → 25.5% |

세 target 모두 GMM prior에서 평균 분산은 더 낮고 CFM 오차는 더 컸다. CFM의 시간 평균 공간 겹침은 여섯 case에서 24.6–33.5%였다. 상위 두 영역이 독립이고 각각 약 20%라면 기준 겹침은 약 20%다. 이 결과는 현재의 target·학습 조건·세 seed에서 관측한 관계이며, 분산과 오차의 인과관계나 일반적인 prior의 우열을 뜻하지 않는다.

## 시간 재생과 데이터 전송

### 발표용 추천 시점

02·03의 **추천 시점** 버튼은 선택한 Target과 모델에 맞는 실제 평가 시점으로 이동한다. 02는 서로 다른 조건부 속도가 상쇄되고 분산이 높은 장면, 03은 두 prior의 공간 겹침 차이가 잘 드러나는 장면을 골랐다.

| Target | 02 속도·분산 | 03 CFM | 03 Oracle |
| --- | ---: | ---: | ---: |
| 2-mode GMM | 0.30 | 0.60 | 0.25 |
| 3-mode GMM | 0.30 | 0.40 | 0.75 |
| 4-mode GMM | 0.30 | 0.80 | 0.75 |

401개 시점의 실제 자료와 인접 ±0.025 구간을 확인해 선택한 발표 예시이며, 전체 시간의 결과를 대표하는 통계로 사용하지 않는다. 02의 선택은 기본 위치 (0, −0.125)를 기준으로 했지만, 버튼은 시간만 바꾸고 사용자가 탐색하거나 고정한 좌표를 유지한다. CFM/Oracle을 바꾸면 추천 시점만 갱신되고, 버튼을 눌러야 이동한다. 결과 표는 기존의 전체 기준 시점 평균을 그대로 사용하며 **평균 분산·학습 오차**와 **공간 겹침**을 별도 분석으로 구분한다.

시간 바로가기는 0과 0.5를 제공한다. 1은 슬라이더나 재생으로 선택할 수 있다. 성분별 확률과 세부 범례는 계속 표시한다.

### 데이터와 재생

웹 재생은 **401개 시점, dt=0.0025**를 사용한다. 각 시점에서 Gaussian conditioning 계수를 Float64로 계산하고, 새로 학습한 12개 모델을 target별로 직접 평가했다. 두 시점 사이의 오차 지도를 보간해 만든 자료가 아니다. [재생 exporter](experiments/04_export_playback.py)

- **선택한 target만 전송:** 작은 target 목록을 읽은 뒤, 선택한 분포의 설정과 압축 계수만 받는다. Worker가 해석 계수로 밀도·속도·분산·posterior를 복원한다. 다른 target의 데이터는 선택 전까지 요청하지 않는다.
- **오차는 구간별 전송:** 03을 위한 Float32 오차는 보통 네 시점씩 묶고 다음 구간을 미리 읽는다. 압축 파일이 205,000바이트를 넘으면 더 나눈다. 각 target의 전체 오차 파일은 약 16.8 MB이지만 처음부터 모두 받지 않는다.
- **무손실 압축:** Float32 비트 차분, zigzag, byte shuffle, gzip을 사용하며 원래 Float32 비트를 복원한다. 계수도 정밀도를 줄이지 않고 gzip을 작은 part로 나눠 전송한다. 각 part와 전체 hash를 검증한다.
- **캐시와 화면 갱신:** 재생 배열 캐시는 40 MiB·40개 시점 이내이며 성분 수에 맞춰 줄어든다. Worker는 최대 네 압축 해제 구간을 보관한다. 0→1 재생은 8초 기준이며, 데이터가 늦으면 현재 화면을 유지한다. 화면 밖의 그래프는 불필요하게 다시 그리지 않는다.
- **렌더링:** WebGL2에서는 필드의 색·경계·등고선을 GPU로 계산하고, 지원되지 않으면 Canvas를 사용한다. 재생 속도는 기기·브라우저·네트워크에 따라 달라진다.

| Target | 첫 압축 계수 | 초기 t=0.6 오차 구간 | 시점 수 |
| --- | ---: | ---: | ---: |
| 2-mode GMM | 218,270 B | 168,405 B | 401 |
| 3-mode GMM | 323,898 B | 166,694 B | 401 |
| 4-mode GMM | 423,966 B | 166,202 B | 401 |

파일 크기는 [현재 target 목록](data/targets/index.json)에 기록되어 있다. HTML·JavaScript·폰트·분포 설정·전송 목록과 미리 읽는 다음 구간은 별도다. 학습 checkpoint는 재현용이며 웹에서 다운로드하지 않는다.

02의 공통 0–12 색상 눈금은 모든 새 데이터의 HDR95 최대 분산을 포함한다. Target별 HDR95 최대는 약 **10.141, 11.795, 9.763**이다. 표시 영역 밖의 더 큰 값도 원본 데이터에는 그대로 보존한다. 21개 연구 시점에서 밀도·분산의 일치 및 분산·오차·겹침 마스크의 일치는 각 target의 검증 기록에 있다: [2-mode](data/retrained/bimodal/playback/validation.json), [3-mode](data/retrained/asymmetric3/playback/validation.json), [4-mode](data/retrained/asymmetric4/playback/validation.json).

## 실행과 재현

저장된 결과로 웹을 열려면 저장소 루트에서 실행한다.

```sh
python -m http.server 8000
```

[로컬 시연](http://127.0.0.1:8000/)은 저장된 결과를 읽으며 모델을 학습하지 않는다. 전체 학습·평가는 [GitHub Actions workflow](.github/workflows/retrain-horizontal.yml)와 같은 Python 3.11, NumPy 2.2.6, SciPy 1.15.3, PyTorch 2.7.1 CPU 환경에서 재현할 수 있다.

```sh
python -m experiments.retrain_all --target bimodal
python -m experiments.retrain_all --target asymmetric3
python -m experiments.retrain_all --target asymmetric4
python -m experiments.retrain_all --summarize
```

학습을 반복하지 않고 저장된 checkpoint로 연구용 중간 자료를 복원하려면 다음 명령을 사용한다. 다른 target은 `bimodal`을 `asymmetric3` 또는 `asymmetric4`로 바꾼다.

```sh
python -m experiments.01_compare_priors --target bimodal
python -m experiments.02_inspect_local_variance --target bimodal
python -m experiments.03_compare_learned_errors --target bimodal --device cpu --evaluate-only
python -m experiments.04_export_playback --target bimodal --time-steps 400 --chunk-size 4
```

기본 출력은 `data/retrained/<target>/`이다. 마지막 exporter의 `--time-steps 1000`은 1001개 시점, dt=0.001을 만든다. 공개 재생 자료의 시간을 바꿀 때는 catalog와 화면이 요구하는 시점 수 및 검증 조건도 함께 맞춰야 한다.

전체 endpoint NPZ, 21시점의 중간 격자 파일, 일반 `models.pt`는 재생 자료 또는 checkpoint archive와 중복되므로 새 데이터의 Git 파일에는 포함하지 않는다. 분포 설정·평가 요약·학습 checkpoint·계수·오차 chunk·검증 기록은 보존한다. checkpoint part는 hash를 검증해 복원하며 `torch.load(..., weights_only=True)`로 읽는다. 자세한 저장 형식과 재현 절차는 [target 문서](data/targets/README.md)에 있다.

### 이전 실험 자료

`data/prior_comparison`, `data/local_variance`, `data/learned_errors`, `data/playback`, `data/targets/asymmetric3`, `data/targets/asymmetric4`는 **수정 전 prior를 사용한 이전 결과**다. 현재 catalog는 이 경로를 사용하지 않는다. 이 자료의 재현에는 당시 코드를 함께 사용해야 한다. [이전 버전](https://github.com/yejune-ko/flow-matching-priors/tree/885ff3ba2234f39dc4b1b124ee492c6b015e8678)

## 참고 문헌

Yaron Lipman, Ricky T. Q. Chen, Heli Ben-Hamu, Maximilian Nickel, Matt Le. [Flow Matching for Generative Modeling](https://arxiv.org/abs/2210.02747), ICLR 2023.
