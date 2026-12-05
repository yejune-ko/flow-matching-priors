# How Do Priors Shape Flow Matching?

평균과 공분산이 같은 두 출발 분포에서 조건부 속도 분산과 MLP의 속도 예측 오차를 비교한다. 출발 분포(prior)는 표준 Gaussian과 2-mode GMM이다. 두 실험의 도착 분포(target)는 같다.

현재 단계는 실험 조건 확정과 표본 검증이다. [1단계 Colab 노트북](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/main/notebooks/01_experiment_setup.ipynb)

## 실험 조건

| 분포 | 성분 혼합비 | 성분 중심 | 성분별 분산 (x, y) |
|---|---|---|---|
| 표준 Gaussian prior | 1 | (0, 0) | (1, 1) |
| GMM prior | ½, ½ | (−0.8, 0), (0.8, 0) | 모두 (0.36, 1) |
| 고정 target | ½, ½ | (−1.6, −1.2), (1.6, 1.2) | 각각 (0.10, 0.25), (0.40, 0.25) |

두 prior의 평균은 (0, 0), 전체 공분산은 단위행렬이다. GMM prior의 두 성분은 가로축을 따라 놓인다. Target의 두 성분은 대각선에 놓이며 오른쪽 위 성분의 가로 분산이 더 크다. Target의 전체 공분산은 `[[2.81, 1.92], [1.92, 1.69]]`이다.

[실험 설정](configs/experiment.json)의 `priors`와 `target`은 본실험 분포다. `reference_targets.vertical`은 비교용 세로 배치다. 두 target 모두 평균은 (0, 0), 성분 중심 사이 거리는 4, 두 좌표의 분산 합은 4.5다.

## 표본 생성과 검증

출발점 $X_0$, 도착점 $X_1$, 시간 $t\sim U[0,1]$을 서로 독립적으로 추출한다. 위치는 $X_t=(1-t)X_0+tX_1$이다. 모델 입력은 $(X_{t,x},X_{t,y},t)$이고 학습 정답은 2차원 속도 $U=X_1-X_0$이다.

1단계 노트북은 CPU에서 [표본 생성 코드](src/sampling.py)를 실행한다. 난수 시드 2026으로 prior마다 50,000쌍을 생성하고, 표본 평균·공분산 및 성분 쌍의 빈도를 이론값과 비교한다. 50,000은 검증용 표본 수다.

## 웹 시각화

저장소 루트에서 다음 명령을 실행한다. 웹 데이터 생성과 로컬 서버에는 Python 3 표준 라이브러리를 사용한다.

```sh
python src/export_paths.py
python -m http.server 8000 --directory docs
```

[로컬 미리보기](http://localhost:8000)의 시간 슬라이더는 설정 파일의 `times`에 지정한 시점을 선택한다. 타원 하나는 출발·도착 성분 한 쌍의 보간 분포다. 타원의 중심은 성분 평균의 가중합 $(1-t)\mu_0+t\mu_1$이고, 가로·세로 반지름은 각 좌표의 표준편차다. 독립인 두 성분의 보간 공분산은 $(1-t)^2\Sigma_0+t^2\Sigma_1$이다.

[생성 스크립트](src/export_paths.py)는 설정 파일에서 [웹 데이터](docs/data/paths.json)를 생성한다. 설정을 변경하면 웹 데이터를 다시 생성해 함께 커밋한다. GitHub Pages 배포 시 원본 경로는 `main` 브랜치의 `/docs`다.

## 후속 실험

다음 단계에서 정확한 marginal velocity와 조건부 속도 분산을 계산한다. 이후 개별 속도 $U$로 학습한 MLP와 정확한 marginal velocity로 학습한 MLP의 예측 오차를 비교한다.

고정 평가 표본은 `data/eval/`, 모델·시드별 평가 기록은 `results/`, 임시 체크포인트는 `runs/`에 저장할 예정이다. 보존할 모델 가중치는 GitHub Release에 첨부한다.
