<<<<<<< HEAD
# FDSNWS Data Availability

SeisComP FDSNWS availability API로 네트워크·스테이션·채널을 선택하고, 기간별 데이터 가용성을 차트와 요약 테이블로 보여 주는 웹 앱입니다.

## 폴더 구조

| 경로 | 설명 |
|------|------|
| `public/` | 정적 자산 (HTML, `css/`, `js/`). Node 서버의 문서 루트 |
| `public/js/core/` | 공통 모듈 (`errors.js` 표준 에러, `escape.js` XSS 완화) |
| `server/` | HTTP 서버·프록시 (`index.js` 진입점, `config.js`, `logger.js`, `http-server.js`) |
| `logs/` | 실행 시 생성되는 로그 파일 (`error.log`, `combined.log`) |

## 빠른 시작

1. 의존성 설치: `npm install`
2. 환경 복사: `.env.example`을 `.env`로 복사 후 값 수정
3. 서버 실행: `npm start`
4. 브라우저: `http://localhost:3000/?useProxy=1` (CORS 우회 시)

직접 FDSN에 붙을 수 있으면 `public/index.html`을 연 뒤 프록시 없이 사용할 수 있습니다. 이 경우 `window.__APP_CONFIG__`의 `fdsnwsDirectBase`가 사용됩니다.

## 환경 변수 (.env)

`.env.example` 참고. 주요 항목:

- `PORT`, `HOST` — 바인드 주소
- `FDSNWS_TARGET` — 프록시 업스트림 베이스 URL
- `FDSNWS_AVAILABILITY_PATH`, `FDSNWS_STATION_PATH` — 서비스 경로
- `LOG_LEVEL`, `LOG_DIR` — 로깅
- `CORS_ORIGIN` — 운영에서는 구체 출처 권장 (`*`는 개발용)
- `SECURITY_HEADERS_ENABLED` — CSP 등 보안 헤더

서버가 `index.html`을 제공할 때 `window.__APP_CONFIG__`를 `.env` 값으로 덮어씁니다.

## 에러 응답 형식

서버 JSON 에러(프록시 실패·정적 404 등):

```json
{ "status": 502, "message": "업스트림 서버에 연결할 수 없습니다.", "code": "PROXY_UPSTREAM_ERROR" }
```

클라이언트는 `AppError`(`status`, `message`, `code`)로 동일한 개념을 사용합니다.

## 보안 참고

- 이 앱은 **SQL DB를 사용하지 않아** SQL Injection 해당 사항이 없습니다.
- 프록시 경로는 `//`, `..`, 백슬래시 등을 거부해 **SSRF/경로 혼동**을 완화합니다.
- 업스트림으로 **Cookie·Authorization** 헤더를 전달하지 않습니다.
- HTML 출력은 `DomEscape`·`textContent` 기반 이스케이프로 **XSS**를 줄입니다.
- 운영 시 `Content-Security-Policy` 등 헤더가 적용됩니다(CDN ApexCharts 허용 포함).
=======
# DataAvailability Based FDSNWS



## Getting started

To make it easy for you to get started with GitLab, here's a list of recommended next steps.

Already a pro? Just edit this README.md and make it your own. Want to make it easy? [Use the template at the bottom](#editing-this-readme)!

## Add your files

- [ ] [Create](https://docs.gitlab.com/ee/user/project/repository/web_editor.html#create-a-file) or [upload](https://docs.gitlab.com/ee/user/project/repository/web_editor.html#upload-a-file) files
- [ ] [Add files using the command line](https://docs.gitlab.com/ee/gitlab-basics/add-file.html#add-a-file-using-the-command-line) or push an existing Git repository with the following command:

```
cd existing_repo
git remote add origin https://git.eq.kigam.re.kr/bikim/DataAvailability_based_FDSNWS.git
git branch -M main
git push -uf origin main
```

## Integrate with your tools

- [ ] [Set up project integrations](https://git.eq.kigam.re.kr/bikim/DataAvailability_based_FDSNWS/-/settings/integrations)

## Collaborate with your team

- [ ] [Invite team members and collaborators](https://docs.gitlab.com/ee/user/project/members/)
- [ ] [Create a new merge request](https://docs.gitlab.com/ee/user/project/merge_requests/creating_merge_requests.html)
- [ ] [Automatically close issues from merge requests](https://docs.gitlab.com/ee/user/project/issues/managing_issues.html#closing-issues-automatically)
- [ ] [Enable merge request approvals](https://docs.gitlab.com/ee/user/project/merge_requests/approvals/)
- [ ] [Automatically merge when pipeline succeeds](https://docs.gitlab.com/ee/user/project/merge_requests/merge_when_pipeline_succeeds.html)

## Test and Deploy

Use the built-in continuous integration in GitLab.

- [ ] [Get started with GitLab CI/CD](https://docs.gitlab.com/ee/ci/quick_start/index.html)
- [ ] [Analyze your code for known vulnerabilities with Static Application Security Testing(SAST)](https://docs.gitlab.com/ee/user/application_security/sast/)
- [ ] [Deploy to Kubernetes, Amazon EC2, or Amazon ECS using Auto Deploy](https://docs.gitlab.com/ee/topics/autodevops/requirements.html)
- [ ] [Use pull-based deployments for improved Kubernetes management](https://docs.gitlab.com/ee/user/clusters/agent/)
- [ ] [Set up protected environments](https://docs.gitlab.com/ee/ci/environments/protected_environments.html)

***

# Editing this README

When you're ready to make this README your own, just edit this file and use the handy template below (or feel free to structure it however you want - this is just a starting point!). Thank you to [makeareadme.com](https://www.makeareadme.com/) for this template.

## Suggestions for a good README
Every project is different, so consider which of these sections apply to yours. The sections used in the template are suggestions for most open source projects. Also keep in mind that while a README can be too long and detailed, too long is better than too short. If you think your README is too long, consider utilizing another form of documentation rather than cutting out information.

## Name
Choose a self-explaining name for your project.

## Description
Let people know what your project can do specifically. Provide context and add a link to any reference visitors might be unfamiliar with. A list of Features or a Background subsection can also be added here. If there are alternatives to your project, this is a good place to list differentiating factors.

## Badges
On some READMEs, you may see small images that convey metadata, such as whether or not all the tests are passing for the project. You can use Shields to add some to your README. Many services also have instructions for adding a badge.

## Visuals
Depending on what you are making, it can be a good idea to include screenshots or even a video (you'll frequently see GIFs rather than actual videos). Tools like ttygif can help, but check out Asciinema for a more sophisticated method.

## Installation
Within a particular ecosystem, there may be a common way of installing things, such as using Yarn, NuGet, or Homebrew. However, consider the possibility that whoever is reading your README is a novice and would like more guidance. Listing specific steps helps remove ambiguity and gets people to using your project as quickly as possible. If it only runs in a specific context like a particular programming language version or operating system or has dependencies that have to be installed manually, also add a Requirements subsection.

## Usage
Use examples liberally, and show the expected output if you can. It's helpful to have inline the smallest example of usage that you can demonstrate, while providing links to more sophisticated examples if they are too long to reasonably include in the README.

## Support
Tell people where they can go to for help. It can be any combination of an issue tracker, a chat room, an email address, etc.

## Roadmap
If you have ideas for releases in the future, it is a good idea to list them in the README.

## Contributing
State if you are open to contributions and what your requirements are for accepting them.

For people who want to make changes to your project, it's helpful to have some documentation on how to get started. Perhaps there is a script that they should run or some environment variables that they need to set. Make these steps explicit. These instructions could also be useful to your future self.

You can also document commands to lint the code or run tests. These steps help to ensure high code quality and reduce the likelihood that the changes inadvertently break something. Having instructions for running tests is especially helpful if it requires external setup, such as starting a Selenium server for testing in a browser.

## Authors and acknowledgment
Show your appreciation to those who have contributed to the project.

## License
For open source projects, say how it is licensed.

## Project status
If you have run out of energy or time for your project, put a note at the top of the README saying that development has slowed down or stopped completely. Someone may choose to fork your project or volunteer to step in as a maintainer or owner, allowing your project to keep going. You can also make an explicit request for maintainers.
>>>>>>> 96b908bdb7d1a7721953f98aa793ee86070fd56e
