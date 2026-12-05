# How Do Priors Shape Flow Matching?

2차원 Gaussian prior와 2-mode GMM prior에서 독립적으로 뽑은 출발점과 도착점을 선형 보간합니다. 첫 예제는 시간에 따라 성분들이 어디에 분포하는지 보여 줍니다.

**1단계 · 실험조건 확정** · [CPU Colab 노트북 열기](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/main/notebooks/01_experiment_setup.ipynb)

각 prior에서 출발점 X₀, 공통 target에서 도착점 X₁을 독립적으로 뽑습니다. 매 표본의 시간 t도 독립적으로 [0, 1]에서 균일 추출합니다. 모델 입력은 세 수 (Xₜ의 두 좌표, t)이고 학습 정답은 두 수 U = X₁ − X₀입니다. 여기서 Xₜ = (1−t)X₀ + tX₁입니다.

노트북은 혼합분포의 평균과 전체 공분산을 수식으로 계산하고, seed 2026으로 prior당 50,000쌍을 생성해 표본과 비교합니다. 이 수는 1단계 점검용이며 학습 배치 크기와 독립적입니다. 각 성분의 `variance`는 두 좌표의 분산입니다. 설정의 `times`는 홈페이지에 표시할 시점입니다.

## 실행

저장소 루트에서 다음 명령으로 예제 데이터를 재생성하고 페이지를 미리 볼 수 있습니다. Python 3의 표준 라이브러리를 사용합니다.

```sh
python src/export_paths.py
python -m http.server 8000 --directory docs
```

브라우저에서 http://localhost:8000 을 연 뒤 시간 슬라이더로 두 prior를 비교합니다. [웹 데이터 생성용 Colab 예제](https://colab.research.google.com/github/yejune-ko/flow-matching-priors/blob/main/notebooks/start.ipynb)에서도 같은 데이터를 생성할 수 있습니다.

## 실험 설정

`configs/experiment.json`에 혼합비, 성분 평균, 각 좌표의 분산, 시점을 기록합니다. 초기 예제로 GMM prior의 평균을 (±0.8, 0), 각 성분의 분산을 (0.36, 1)로 두었습니다. 전체 prior의 평균은 (0, 0), 공분산은 항등행렬로 표준 Gaussian과 같습니다. 예제 target의 두 평균은 (0, ±2), 성분 공분산은 0.25 I입니다.

독립적인 성분 쌍의 중간 위치는 X_t = (1−t)X₀ + tX₁입니다. 평균은 두 평균의 선형 보간이며 공분산은 (1−t)²Σ₀ + t²Σ₁입니다. 홈페이지는 각 성분의 평균과 좌표별 표준편차를 타원으로 표시합니다.

## 코드와 데이터

- `src/export_paths.py`는 설정에서 홈페이지가 읽을 `docs/data/paths.json`을 생성합니다. 설정을 바꿀 때 두 파일을 함께 커밋합니다.
- `notebooks/start.ipynb`는 Colab에서 같은 스크립트를 실행합니다. Colab에서 바꾼 파일을 보관하려면 커밋·푸시하거나 로컬 저장소로 내려받습니다.
- `docs/`에는 홈페이지와 표시용 데이터가 들어갑니다. GitHub Pages 배포 원본으로 `main`의 `/docs`를 지정할 수 있습니다.
- 이후 학습 단계에서는 고정 평가 표본을 `data/eval/`에, 모델·seed별 평가 기록을 `results/`에 저장합니다. 반복 학습 중의 임시 체크포인트는 `runs/`에 두고 보존할 가중치는 Release에 첨부합니다.

이 예제 다음에 구현할 내용은 정확한 marginal velocity와 conditional 분산 계산, 두 MLP의 학습 및 평가입니다.
