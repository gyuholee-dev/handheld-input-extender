// SPDX-License-Identifier: GPL-3.0-only
export const ko = {
  app: { title: 'Handheld Input Extender', loading: '불러오는 중' },
  profiles: {
    title: '프로필', new: '새 프로필', import: '가져오기', export: '내보내기', duplicate: '복제', delete: '삭제',
    makeDefault: '기본으로 지정', isDefault: '기본', builtin: '내장', name: '이름', copySuffix: '복사본', untitled: '새 프로필',
    passthroughNote: '통과 프로필은 아무것도 바꾸지 않으며 편집하거나 삭제할 수 없습니다.',
  },
  editor: { save: '저장', revert: '되돌리기', unsaved: '저장하지 않은 변경이 있습니다.', saved: '저장했습니다.' },
  tabs: { buttons: '버튼', touch: '터치', wheel: '휠', overlay: '오버레이 모양' },
  buttons: { original: '원래', reset: '원래대로' },
  wheel: { title: '휠', up: '휠 위', down: '휠 아래', click: '휠 클릭' },
  outputs: {
    original: '원래 동작', none: '없음 (입력 끄기)', pick: '출력 선택', gamepad: '게임패드', keyboard: '키보드', mouse: '마우스', system: '시스템', app: '앱',
    capture: '키를 눌러 입력', capturing: '원하는 키를 누르세요', captureFail: '지정할 수 없는 키입니다.',
  },
  touch: {
    hint: '빈 곳을 끌어 영역을 만듭니다. 영역을 끌면 이동하고, 오른쪽 아래 모서리를 끌면 크기가 바뀝니다.',
    grid: '격자', gridOff: '끔', split: '분할', columns: '가로', rows: '세로', full: '전체 화면 편집', exitFull: '전체 화면 끝내기',
    clear: '모두 삭제', remove: '영역 삭제', output: '출력', label: '라벨', labelAuto: '자동', none: '선택한 영역이 없습니다.', count: '영역',
    splitHint: '선택한 영역(없으면 화면 전체)을 나눕니다.',
  },
  overlay: {
    color: '색', opacity: '투명도', labels: '라벨 표시', preview: '미리보기',
    perf: '성능 오버레이(MangoHud)를 켜면 터치 영역 표시가 보이지 않습니다.',
    global: '표시 켜기·끄기와 표시 시점은 게임 모드의 Decky 메뉴에서 정합니다.',
  },
  dialog: {
    ok: '확인', cancel: '취소', close: '닫기',
    deleteProfile: '"{name}" 프로필을 삭제할까요? 이 프로필의 게임 지정도 함께 없어집니다.',
    discard: '저장하지 않은 변경을 버릴까요?',
    clearRegions: '터치 영역을 모두 삭제할까요?',
    importFail: '프로필 파일을 읽을 수 없습니다.',
  },
  info: {
    title: '정보', version: '버전', license: '라이선스', device: '기기',
    web: '웹 접속', webNote: '같은 네트워크의 웹 브라우저에서 열 수 있습니다. 아직 비밀번호가 없으므로 믿을 수 있는 네트워크에서 쓰세요.',
    tested: 'Lenovo Legion Go 2에서 개발하고 시험했습니다.',
    requires: 'Linux 스팀 게임 모드, InputPlumber, Decky Loader가 필요합니다. Windows와 데스크톱 전용 환경은 지원하지 않습니다.',
  },
  footer: { connected: '데몬에 연결됨', disconnected: '데몬에 연결할 수 없습니다.', refused: '데몬이 요청을 처리하지 못했습니다.', retry: '다시 연결', device: '기기', gameModeOnly: '매핑은 게임 모드에서만 적용됩니다.' },
};
