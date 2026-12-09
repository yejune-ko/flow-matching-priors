# Flow Matching에서의 prior 비교

평균과 공분산이 같은 Gaussian prior와 GMM prior를 세 가지 target에 연결한다. **두 prior × 세 target, 총 여섯 case**에서 각 성분 조합의 속도가 하나의 marginal velocity를 만드는 과정과, 국소 속도 분산·학습 오차의 관계를 비교한다. [웹 시연](https://yejune-ko.github.io/flow-matching-priors/)

상단 **Target** 선택기로 기존 두 모드, **비대칭 3**, **비대칭 4**를 전환한다. 추가한 두 target은 성분 비중·위치·크기·기울기가 다른 Gaussian mixture다. 선택한 target의 Gaussian/GMM 비교가 세 실험에 함께 적용되며, 시간과 고정한 탐색 위치는 유지된다.

| Target | 성분 비중 | 모양 | Gaussian / GMM의 성분 연결 수 |
| --- | --- | --- | --- |
| [기존 두 모드](data/prior_comparison/setup.json) | 50% · 50% | 기존의 대각선 두 군집 | 2 / 4 |
| [비대칭 3](data/targets/asymmetric3/prior_comparison/setup.json) | 55% · 30% · 15% | 넓은 주 군집과 방향·폭이 다른 작은 두 군집 | 3 / 6 |
| [비대칭 4](data/targets/asymmetric4/prior_comparison/setup.json) | 45% · 25% · 20% · 10% | 불규칙한 간격, 서로 다른 네 타원형 군집 | 4 / 8 |

## 웹 시연

**Prior / Flow**는 흰 배경과 짙은 글씨를 기본으로, 각 실험에서 의미가 다른 영역과 벡터를 선명한 색으로 구분하는 스크롤형 실험 페이지다. 상단 목차로 각 실험에 바로 이동할 수 있다. 세 실험의 시간 슬라이더와 재생 버튼은 같은 시각을 공유한다.

1. **분포의 변화** — 두 prior의 보간 분포를 3D 확률 밀도로 비교한다. 시간과 회전은 동기화되며, 두 그래프는 모든 시점에서 동일한 x₁, x₂, z축 범위를 사용한다. 드래그하거나 입체/위/옆 버튼으로 시점을 바꾸고 등고선을 켜거나 끈다. 2D 표본으로 전환하면 같은 target 표본을 공유하는 기존 산점도를 확인할 수 있다. 밀도는 독립 Gaussian mixture의 선형 보간 평균과 공분산으로 해석적으로 계산한다.
2. **속도의 방향과 분산** — Gaussian과 GMM의 속도 분산을 별도 지도로 나란히 비교한다. 선택한 target 안에서 두 지도는 모든 시점에 같은 색상과 범위를 사용한다. 범위는 범례에 표시하며, 재생 중 최대값에 따라 바꾸지 않는다. 고정 등고선과 옅은 좌표 안내선으로 지형을 읽으며, 상수 분산에서는 장식적인 높낮이나 등고선을 만들지 않는다. 위쪽의 크게 표시한 현재 분포나 분산 지도에서 마우스를 움직이면 두 prior에 같은 위치의 조건부 평균 경로와 속도 화살표가 표시된다. 클릭하면 두 지도의 선택 좌표가 함께 고정되어 마우스를 밖으로 옮겨도 유지된다. 다른 위치를 클릭하면 고정점을 옮기며, **고정 해제** 또는 Escape로 다시 마우스를 따라 탐색한다. 고정 중에도 시간 변경과 입체 회전이 가능하다. 출발·도착 분포는 작은 참고 그림으로 두고 현재 분포를 크게 보여준다. 작은 조건부 평균 출발점·도착점과 분리한 화살촉으로 경로의 방향을 표시한다. 성분 연결과 확률은 간결한 목록으로 두며, 마우스를 올리거나 키보드로 초점을 옮기면 해당 경로와 화살표를 같은 색으로 강조한다. 성분 수가 많을 때도 각 연결을 서로 다른 색으로 구별한다. 화살표 길이는 원래 조건부 속도의 크기를 나타내고, 진하기와 굵기는 해당 component pair의 posterior를 나타낸다. 검정 점선 화살표는 posterior 가중 평균인 marginal velocity다. 모든 벡터에 같은 길이 배율을 적용하며, 격자 경계 밖으로 이어지는 벡터는 겹화살촉으로 표시한다. 터치와 방향키로도 위치를 선택하고, 그래프에 키보드 초점을 둔 상태에서 Enter나 Space로 고정·해제를 전환할 수 있다.
3. **분산과 오차의 겹침** — Gaussian과 GMM의 공간 지도를 나란히 비교한다. 높은 분산 영역과 큰 오차 영역은 보라·금색 계열의 면과 선명한 경계로, 겹침은 짙은 색과 가는 사선 무늬로 구분한다. 비교 영역의 외곽과 좌표 안내선은 옅게 표시한다. 각 지도 제목 옆에는 높은 분산 영역 중 오차도 큰 위치의 비율을 표시한다. CFM과 Oracle을 전환할 수 있다. 밀도는 분석할 주요 분포 영역을 정하는 데만 사용하고, 그 안의 위치는 같은 비중으로 센다.

02·03은 평면 지도가 기본이며 **입체** 버튼으로 분산 표면을 볼 수 있다. 높이는 속도 분산이고, z축은 선택한 target의 두 prior와 모든 시점에서 고정한다. 두 표면은 함께 회전한다. 02의 입체 화살표는 선택점과 같은 높이의 수평면에 놓이므로 분산 표면의 경사와 구별된다. 03의 색은 평면과 같은 상위 영역이며, 3D 면적을 통계에 사용하지 않는다. WebGL을 지원하지 않는 환경에서도 같은 메시를 Canvas로 그려 입체 보기를 유지한다. 01의 확률 밀도 높이와 모든 그래프의 공간 좌표 범위는 세 target에 공통으로 적용한다.

홈페이지는 그래프와 조작에 필요한 설명만 표시한다. 분포 파라미터, 수식과 학습 조건은 아래 문서와 실험 코드에서 확인할 수 있다. 분포 그림은 독립 endpoint의 선형 보간이며, 학습된 velocity field의 ODE 궤적은 아니다.

## 시간 재생과 데이터 전송

웹은 **401개 시점, 시간 간격 0.0025**를 사용한다. 이전의 21개 시점·간격 0.05보다 시간 구간이 20배 촘촘하다. 재생 데이터는 [04_export_playback.py](experiments/04_export_playback.py)에서 해상도를 지정해 다시 만들 수 있다.

```sh
# 저장된 12개 모델을 유지하고 401개 시점에서 다시 평가
python experiments/04_export_playback.py --time-steps 400

# 더 작은 시간 간격: 1001개 시점, dt=0.001
python experiments/04_export_playback.py --time-steps 1000
```

각 시점의 Gaussian conditioning 계수를 Float64로 계산하고, 학습된 CFM·Oracle 모델도 해당 시점에서 직접 평가한다. 기존 두 프레임 사이의 오차 지도를 시간 보간하지 않는다. 01~03의 학습 표본·모델·21개 시점 held-out 통계는 연구 기준 자료로 유지하며, 촘촘한 웹 재생 자료는 [data/playback](data/playback/)에 따로 저장한다.

- **선택한 target만 전송:** 첫 요청은 작은 target 목록, 선택한 분포 설정과 압축 계수다. 다른 target의 데이터는 선택하기 전에는 요청하지 않는다. Worker가 계수로 밀도·분산·속도·posterior를 복원하므로 01·02에는 학습 오차 파일이 필요하지 않다. 기본 두 모드의 압축 계수·목록은 약 0.208 MB이다.
- **구간 단위 전송:** 03의 오차는 몇 개 시점씩 나눈 Float32 파일로 받고 다음 구간을 미리 읽는다. 새 target은 구간당 최대 4개 시점이며 압축 파일 크기가 205,000바이트를 넘지 않게 추가 분할한다. 기존 두 모드는 5개 시점씩 유지하며 초기 t=0.6 구간은 약 0.190 MB, 전체 재생 파일 합계는 약 15.9 MB이다. 처음부터 전체를 다운로드하지 않는다.
- **무손실 압축:** 시간에 따른 Float32 비트 패턴의 차분, zigzag, byte shuffle, gzip을 사용한다. 원래 Float32 배열을 비트 단위로 복원하며, 압축을 위해 값을 양자화하지 않는다. 파일 이름에 내용 hash를 넣어 캐시가 다른 배포의 자료와 섞이지 않게 한다.
- **제한된 메모리:** 화면 쪽 재생 배열 캐시는 40 MiB·40개 시점을 상한으로 두며, 성분 수가 늘면 보관하는 시점 수를 줄인다. Worker는 최대 4개 압축 해제 구간을 보관한다. 이는 재생 데이터 캐시의 상한이며 브라우저 전체 메모리 수치를 뜻하지 않는다. 시간 해상도를 높여도 전체 시점의 배열·질감을 동시에 만들지 않는다. 멀리 이동하면 불필요한 구간 요청을 취소하고, target을 바꾸면 이전 Worker와 캐시를 정리한다.
- **화면 갱신:** 0→1 재생은 8초를 기준으로 `requestAnimationFrame`의 경과 시간을 사용한다. 준비된 시점을 한 번에 교체하고, 데이터가 늦으면 현재 화면을 유지한 채 기다린다. 화면 밖의 그래프와 변하지 않는 출발·도착 분포는 다시 그리지 않는다.
- **그래프 렌더링:** WebGL2에서는 65×65 스칼라 필드를 GPU로 보내 색·경계·등고선을 직접 계산한다. 3D 메시도 고정 격자를 재사용한다. WebGL을 사용할 수 없는 환경은 Canvas로 동작하며, 재생 중 표시 작업량을 줄이고 정지하면 원래 품질로 돌아온다. 통계와 선택값은 표시 해상도와 무관하게 원본 격자에서 계산한다.

| 선택한 Target | 첫 압축 계수 | 초기 t=0.6 오차 구간 | 시점 수 |
| --- | ---: | ---: | ---: |
| 두 모드 | 208,373 B | 190,113 B | 401 |
| 비대칭 3 | 337,103 B | 164,488 B | 401 |
| 비대칭 4 | 441,353 B | 166,332 B | 401 |

위 수치는 데이터 파일의 크기이며 HTML·JavaScript·폰트·분포 설정·전송 목록과 미리 읽는 다음 구간은 별도다. 새 target의 계수는 2개 또는 3개 파일로 병렬 전송한 뒤 원래 gzip을 그대로 복원한다. 각 파일과 복원 전후 전체의 SHA-256을 검증하며 수치 정밀도는 줄이지 않는다. 학습 checkpoint는 재현을 위한 저장 자료로, 웹에서 받지 않는다.

### 분산의 표시 범위

02·03의 분산 높이 범위는 target별로 고정한다. 기존 두 모드는 0–12, 비대칭 3은 0–40, 비대칭 4는 0–45다. 같은 target 안에서는 두 prior와 모든 시점에 같은 범위를 사용한다. 새 target의 전 격자 최대 분산은 각각 약 36.28과 42.45지만, 주요 HDR95 영역의 최대는 약 11.80과 9.95다. 드문 꼬리 위치의 큰 값 때문에 주요 영역의 색 차이가 사라지는 것을 줄이기 위해, 새 target의 **02 색상에만 제곱근 눈금**을 사용하고 범례에도 표시한다. 분산 값, 3D 높이, 등고선 수치와 03의 영역·겹침 계산은 그대로다. 기존 두 모드의 색상은 선형 눈금을 유지한다. Target이 다를 때 같은 색이나 화면상 높이를 같은 수치로 해석하지 말고 범례·축을 함께 확인한다.

재생 속도는 기기·브라우저와 네트워크 상태에 따라 달라질 수 있다. 재생 자료의 형식과 검증 기록은 [기존 형식 문서](data/playback/README.md), [비대칭 3 검증](data/targets/asymmetric3/playback/validation.json), [비대칭 4 검증](data/targets/asymmetric4/playback/validation.json)에 있다. 각 target의 원래 21개 시점에서는 밀도·분산 배열과 두 prior·두 objective의 공간 분류 및 겹침 비율이 같은 target의 연구 자료와 동일한지 검사한다.

## 실험 설계

Gaussian prior는 $N(0,I)$이다. GMM prior의 두 성분은 가중치가 같고 중심은 $m=(0.54,-0.72)^\top$와 $-m$이다. 각 성분의 covariance $I-mm^\top$에 성분 중심 사이의 covariance $mm^\top$를 더하면 전체 covariance가 $I$가 된다. 이 두 prior는 세 target에서 동일하다. 기존 두 모드 target은 중심이 $(-1.36,-1.02)$와 $(1.36,1.02)$이고 두 성분의 가중치가 같은 GMM이다. Target 전체의 평균 0, 가로·세로 분산 2.81과 1.69, 두 좌표의 covariance 1.92는 기존 실험 설계와 같다. [기존 분포 파라미터와 표본 설정](data/prior_comparison/setup.json)

기존 두 모드에서는 GMM prior의 두 중심을 잇는 축과 target의 두 중심을 잇는 축이 직교한다. Source 성분 두 개와 target 성분 두 개를 조합하면 네 pair가 생긴다. 이 분포와 예시점은 MLP 학습 전에 위치 밀도, 네 pair의 posterior, 가중 속도의 크기와 방향을 기준으로 선택했다.

추가한 두 target은 성분별 공분산에 서로 다른 고유값과 회전을 적용한다. 전체 평균만 0으로 옮긴 뒤, 공분산 trace가 기존 target과 같은 4.5가 되도록 모든 좌표에 같은 배율을 적용했다. Whitening을 하지 않으므로 성분의 기울기·장단축 비율·상대적 크기와 target 전체의 비등방성이 유지된다. 세 target의 전체 공분산 행렬이 같다는 뜻은 아니다. 기존 source 표본과 시간 표본은 그대로 재사용하며, 각 새 target의 endpoint는 독립 난수 stream으로 생성해 두 prior가 공유한다. 정확한 파라미터와 source 표본의 SHA-256은 각 target의 `setup.json`에 저장한다.

독립적으로 추출한 endpoint $X_0$와 $X_1$ 사이에서 $X_t=(1-t)X_0+tX_1$, 표본 속도는 $U=X_1-X_0$이다. $(x,t)$에서 각 성분 조합 $k$의 posterior를 $r_k$, 그 조합의 조건부 평균 속도를 $b_k$라 두면 **marginal velocity**는 $v^*(x,t)=\sum_k r_k b_k$이다.

### 화살표와 출발·도착점

02의 화살표는 선택한 위치에 도달했다는 조건 아래의 평균 속도다. 각 pair의 조건부 평균 출발점과 도착점은 각각 $\bar x_{0,k}=x-tb_k$, $\bar x_{1,k}=x+(1-t)b_k$이며, $b_k=\bar x_{1,k}-\bar x_{0,k}$이다. 따라서 source와 target 성분의 중심을 단순히 잇는 방향과 다를 수 있다. 위쪽 분포 그림에서 **×는 성분 평균**, 빈 점과 채운 색 점은 **선택한 현재 위치를 조건으로 한 평균 출발점과 도착점**, 검정 점은 현재 위치를 뜻한다. 실제 경로의 방향은 현재 분포 패널의 같은 좌표계 안에서 그린다. 성분 연결을 강조하면 큰 평면 지도에서도 실제 출발–도착점을 점선으로 잇고 이름을 붙인다. 이 선은 전체 시간의 평균 경로이며, 일정한 배율로 그리는 굵은 속도 화살표와 구분한다. 출발·현재·도착 분포는 전체 mixture의 주변 밀도이며, 각 패널의 최대 밀도로 정규화해 상대적인 모양을 보여준다. 모든 패널과 두 prior는 고정 좌표 범위 ±4를 사용한다. 현재 분포 패널을 크게 표시하므로 패널 사이의 화면상 길이 배율은 서로 다르다. 조건부 평균 endpoint가 범위를 벗어나면 경로는 경계에서 잘라 표시하고 범위 밖 endpoint 표시는 생략한다. 선택 위치를 바꿔도 분포의 좌표축과 배경 밀도는 변하지 않는다.

현재 분포는 각 source–target pair의 선형 보간 Gaussian을 prior 성분 가중치의 곱으로 혼합해 계산한다. 성분 연결 옆 posterior는 이 전체 mixture 가중치가 아니라, 선택한 현재 위치에서 각 pair가 차지하는 조건부 확률이다. 연결 경로는 조건부 평균 endpoint 사이의 선형 보간이며 학습된 ODE 경로가 아니다.

**상쇄율** $C=1-\|v^*\|/\sum_k r_k\|b_k\|$은 기여 벡터를 합칠 때 전체 길이에서 상쇄된 비율이다. 화살표가 모두 같은 방향이면 0%, 완전히 상쇄되면 100%이다. **국소 분산** $V(x,t)$는 $X_t=x$일 때 개별 속도의 제곱 편차 $\|U-v^*\|^2$를 평균한 값이다. 분산에는 각 pair 안에 남는 분산과 pair들의 평균 속도 차이가 모두 기여한다.

| 학습 모델 | 회귀에 사용하는 label | 평가 기준 |
| --- | --- | --- |
| CFM | endpoint pair의 속도 $U$ | exact velocity에 대한 제곱 오차 |
| Oracle baseline | 닫힌 형태로 계산한 $v^*(x,t)$ | exact velocity에 대한 제곱 오차 |

같은 target·prior·seed에서 두 모델은 MLP 구조, 초기 가중치, 학습 표본, minibatch 순서를 공유한다. target마다 prior 2종 × 학습 목표 2종 × seed 3개로 12개 모델을 학습한다. 기존 12개 모델을 유지하고 새 target별로 12개씩 실제 학습하여 총 36개 모델을 사용한다. 세 target 모두 3→128→128→128→2 SiLU MLP, 32 epochs, batch size 512, learning rate 0.001을 적용한다. 학습 오차 지도는 격자점마다 세 seed의 제곱 오차를 평균한다. Held-out 통계는 시점마다 학습에서 제외한 endpoint pair 10,000개로 계산한다.

Oracle baseline도 exact velocity를 정답으로 학습하는 MLP이므로 예측 오차가 남는다. $t=0,1$에서는 국소 분산이 위치에 따라 변하지 않아 순위 기반 통계와 분위별 오차를 정의하지 않는다. 다른 시점에서도 분산 값의 동률로 특정 분위 구간이 비어 있을 수 있다. 웹에서는 정의되지 않거나 비어 있는 값을 `—`로 표시한다. 이 실험의 분산과 오차 사이의 관계가 인과관계나 일반적인 prior의 우열을 뜻하지는 않는다.

## 공간 겹침 지도의 기준

세 번째 웹 실험은 격자 위치에서 **분산이 큰 영역과 학습 오차가 큰 영역의 공간적 겹침**을 비교한다.

- **분석 영역:** 각 prior와 시점에서 density가 높은 격자점부터 모아, 저장된 격자 내 density 합의 95% 이상을 포함하는 영역을 선택한다. 경계에서 density가 같은 점은 함께 포함한다. 이는 유한한 표시 범위 안에서 정규화한 확률질량 기준이다.
- **위치별 동일 비중:** 분석 영역 안에서는 density로 다시 가중하지 않는다. 각 격자점을 같은 비중으로 두고 분산과 오차 각각의 80번째 percentile을 구한다. 그 기준보다 큰 값을 상위 영역으로 표시한다. 동률과 격자 개수 때문에 정확히 20%의 점이 선택되지 않을 수 있다.
- **겹침:** 높은 분산 영역의 격자점 중 큰 오차 영역에도 속하는 점의 비율이다. 두 영역을 합친 전체 면적을 분모로 쓰는 IoU와는 다르다.
- **오차:** 기존 저장 결과에서 격자점별 세 seed의 제곱 오차를 평균한 지도를 사용한다. 각 seed의 overlap을 먼저 구해 평균한 기존 held-out 지표와는 다른 계산이다.
- **일정한 분산:** t=0,1에서는 분산이 위치에 따라 달라지지 않으므로 상위 분산 영역과 겹침 비율을 정의하지 않고 `—`로 표시한다.

이 기준은 극저밀도 꼬리의 극단값을 제외하면서, 주요 분포 영역 내부의 공간적 겹침을 보려는 설정이다. Prior마다 분석 영역이 다르므로 이 비율을 전체 prior의 우열로 해석하지 않는다. 기존 두 모드의 분포·표본·학습 모델·재생 자료는 변경하지 않았으며, 새 target도 같은 기준으로 따로 계산한다.

표시에는 원본 65 × 65 격자의 bilinear 보간과 129 × 129 입체 메시를 사용한다. WebGL2 경로는 화면의 각 픽셀에서 필드를 직접 읽고, Canvas 경로는 보간 질감을 사용한다. 경계와 면은 같은 보간 필드 및 분석 임계값을 사용한다. 경계를 부드럽게 그리는 처리는 시각화에만 적용하며, 작은 겹침 영역을 없애거나 영역을 확장하지 않는다. HDR·분위수·상위 영역·겹침 비율은 원본 격자에서 계산한다. 두 보기 사이를 전환하거나 표면을 회전해도 분석 결과는 같다.

## 기존 두 모드의 관측 결과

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
python experiments/04_export_playback.py --time-steps 400
```

새 target은 다음과 같이 생성한다. `asymmetric3`을 `asymmetric4`로 바꾸면 다른 case를 재현한다. 새 target의 결과는 `data/targets/<target>/` 아래에 저장되므로 기존 결과를 덮어쓰지 않는다.

```sh
python experiments/01_compare_priors.py --target asymmetric3
python experiments/02_inspect_local_variance.py --target asymmetric3
python experiments/03_compare_learned_errors.py --target asymmetric3 --device cpu
python experiments/checkpoint_io.py data/targets/asymmetric3/learned_errors
python experiments/04_export_playback.py --target asymmetric3 --time-steps 400 --chunk-size 4
```

새 target의 전체 endpoint NPZ와 중간 21시점 격자 파일은 재생 자료와 중복되므로 Git에 추가하지 않는다. 웹 계수·오차 chunk, 분포 설정, 평가 요약과 학습 checkpoint는 보존한다. Checkpoint는 gzip 후 작은 part로 나누고 각 part·압축 전체·복원한 모델의 SHA-256을 검증한다. 학습 스크립트와 exporter는 일반 `models.pt`가 없으면 이 archive를 직접 읽으며, PyTorch는 `weights_only=True`로 불러온다. 공개된 checkpoint로 재학습 없이 중간 자료를 복원하려면 01·02를 실행한 뒤 다음 명령을 사용한다.

```sh
python experiments/03_compare_learned_errors.py --target asymmetric3 --device cpu --evaluate-only
python experiments/04_export_playback.py --target asymmetric3 --time-steps 400 --chunk-size 4
```

| 생성 코드 | 산출물 |
| --- | --- |
| [01_compare_priors.py](experiments/01_compare_priors.py) | 분포 설정, endpoint 표본, 시연용 산점도 표본 · [prior_comparison](data/prior_comparison/) |
| [02_inspect_local_variance.py](experiments/02_inspect_local_variance.py) | 21개 시점의 65 × 65 격자에 계산한 밀도, 속도, 분산, component posterior · [local_variance](data/local_variance/) |
| [03_compare_learned_errors.py](experiments/03_compare_learned_errors.py) | 학습 가중치, 격자별 오차, held-out 통계, 학습 곡선 · [learned_errors](data/learned_errors/) |
| [04_export_playback.py](experiments/04_export_playback.py) | 저장 모델을 새 시점에서 평가한 웹 재생 자료, 해석 계수, 압축 구간, 검증 기록 · [playback](data/playback/) |

## 참고 문헌

Yaron Lipman, Ricky T. Q. Chen, Heli Ben-Hamu, Maximilian Nickel, Matt Le. [Flow Matching for Generative Modeling](https://arxiv.org/abs/2210.02747), ICLR 2023.
