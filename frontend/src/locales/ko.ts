// SPDX-License-Identifier: GPL-3.0-only
// Button names are the same in every language (lib/inputs.ts); everything else is here.
export const ko = {
  app: { title: 'Input Extender', loading: '불러오는 중' },
  window: { minimize: '최소화', maximize: '최대화', close: '닫기' },
  dialog: { ok: '확인', cancel: '취소', close: '닫기', change: '바꾸기', delete: '삭제' },
  profiles: {
    title: '프로필', new: '새 프로필', import: '가져오기', export: '내보내기', duplicate: '복제', delete: '삭제', rename: '이름 바꾸기',
    makeDefault: '기본으로 지정', isDefault: '기본', builtin: '내장', inUse: '사용 중', use: '지금 사용', more: '프로필 메뉴', name: '이름',
    copySuffix: '복사본', untitled: '새 프로필', game: '게임 지정', importFail: '프로필 파일을 읽을 수 없습니다.',
    deleteConfirm: '"{name}" 프로필을 삭제할까요? 이 프로필의 게임 지정도 함께 없어집니다.',
    passthroughNote: '통과 프로필은 아무것도 바꾸지 않으며 편집하거나 삭제할 수 없습니다. 위의 프로필 상자에서 다른 프로필을 고르세요.',
  },
  tabs: { buttons: '버튼', analog: '스틱·트리거', touch: '터치', overlay: '오버레이' },
  layers: {
    title: '레이어', base: '기본', add: '레이어 추가', edit: '레이어 설정', delete: '레이어 삭제', name: '이름', hold: '누르고 있을 버튼',
    newName: '레이어 {n}', noRoom: '레이어를 더 만들 수 없습니다. 매핑이 없는 버튼이 필요합니다.',
    note: '이 버튼은 레이어를 켜는 일만 합니다. 레이어에서 정하지 않은 입력은 기본의 매핑을 따릅니다.', deleteConfirm: '"{name}" 레이어를 삭제할까요?',
  },
  map: {
    left: '왼손', right: '오른손', extra: '확장 버튼', volume: '볼륨', shoulders: '트리거 · 범퍼', system: '시스템', stick: '스틱', dpad: '방향키',
    face: '버튼', pad: '터치 패드 · 휠', leftPaddle: '왼쪽 패들', rightPaddle: '오른쪽 패들', side: '사이드 버튼', editTouch: '터치 배치 편집',
    editTouchHint: '화면을 눌러 들어갑니다', fold: '{name} 접기', holds: '{name} 켜기', follows: '프로필 그대로',
    padNote: '터치 패드의 지정은 아직 지원하지 않습니다. 원래대로 마우스로 동작합니다.',
  },
  defaults: { button: '기본값', confirm: '이 화면의 지정을 모두 기본값으로 되돌릴까요?', layerConfirm: '이 레이어의 지정을 모두 지우고 기본을 따를까요?' },
  outputs: {
    original: '기본값', none: '없음', together: '함께 누르기', pick: '출력 선택', gamepad: '게임패드', keyboard: '키보드', mouse: '마우스',
    system: '시스템', app: '앱', amount: '밀리는 정도', remove: '빼기', capture: '키를 눌러 입력', capturing: '원하는 키를 누르세요',
    captureFail: '지정할 수 없는 키입니다.', current: '지금 보내는 것', ownAction: '원래 동작', disabled: '아무것도 보내지 않음',
    togetherNote: '켜면 고르는 출력이 더해지고 모두 함께 눌립니다.',
  },
  required: {
    GUIDE: 'Steam 버튼', QUICK: '퀵메뉴',
    last: '{function} 기능은 앞면 버튼 어딘가에 있어야 합니다.', move: '옮길 버튼 고르기', pick: '{function} 기능을 옮길 버튼',
    taken: '{button}의 지금 지정을 {function} 기능으로 바꿀까요?',
  },
  wheel: { up: '휠 위', down: '휠 아래', click: '휠 클릭' },
  analog: {
    output: '보내는 곳', asIs: '그대로', sensitivity: '감도', sensitivityNote: '1.0이 원래 감도입니다.', asButtons: '버튼으로 쓰기',
    threshold: '누르는 기준', thresholdNote: '이만큼 밀면 눌립니다. 버튼을 정하면 그 값은 게임에 가지 않습니다.',
    up: '위', down: '아래', left: '왼쪽', right: '오른쪽', pull: '누르면', unset: '지정 없음',
    LeftStick: 'L Stick', RightStick: 'R Stick', LeftTrigger: 'LT', RightTrigger: 'RT',
  },
  touch: {
    grid: '격자', gridOff: '끔', split: '분할', columns: '가로', rows: '세로', full: '전체 화면', exitFull: '전체 화면 끝내기',
    clear: '모두 삭제', clearConfirm: '터치 영역을 모두 삭제할까요?', remove: '영역 삭제', output: '출력', label: '라벨', labelAuto: '자동',
    none: '영역을 고르면 여기에서 설정합니다.', regions: '터치 영역', draw: '그리는 종류', kind: '종류',
    hint: '빈 곳을 끌어 영역을 만듭니다. 영역을 끌면 이동하고, 오른쪽 아래 모서리를 끌면 크기가 바뀝니다.',
    kinds: { button: '버튼', stick: '스틱', slider: '슬라이더', page: '페이지' }, stick: '움직이는 스틱', trigger: '움직이는 트리거',
    orientation: '방향', vertical: '세로', horizontal: '가로', sensitivity: '감도', add: '영역 추가', noRoom: '영역을 넣을 빈 곳이 없습니다.',
    position: '위치', size: '크기', width: '너비', height: '높이', moveLeft: '왼쪽으로', moveRight: '오른쪽으로', moveUp: '위로', moveDown: '아래로',
    narrower: '좁게', wider: '넓게', shorter: '낮게', taller: '높게',
    stickNote: '처음 닿은 손가락만 인정하고, 영역을 벗어나도 계속 따라갑니다.', sliderNote: '손가락 위치가 트리거 값이 됩니다.',
    pageNote: '외장 모니터 터치 컨트롤러의 화면이 이 영역의 터치를 직접 받습니다. 게임에는 아무것도 보내지 않습니다.',
  },
  overlay: {
    color: '색', opacity: '불투명도', labels: '라벨 표시', preview: '미리보기', empty: '터치 영역이 없습니다. "터치"에서 만드세요.',
    perf: '성능 오버레이(MangoHud)를 켜면 터치 영역 표시가 보이지 않습니다.', global: '표시 켜기·끄기와 표시 시점은 환경설정에 있습니다.',
  },
  settings: {
    title: '환경설정', overlay: '터치 영역 표시', show: '표시', mode: '표시 시점', always: '항상', onTouch: '누를 때', hideDelay: '사라지는 시간',
    haptics: '진동', hapticsOn: '터치할 때 진동', strength: '세기', low: '약', mid: '중', high: '강',
    panel: '외장 모니터 터치 컨트롤러', panelNote: '외장 모니터로 게임을 할 때 이 기기의 화면을 터치 컨트롤러로 씁니다. 처음 켠 뒤에는 게임 모드를 한 번 다시 시작해야 합니다.',
    log: '로그', exportLog: '로그 내보내기', exportNote: '앱, InputPlumber, gamescope, Steam의 기록을 묶어 기기의 다운로드 폴더에 저장합니다.',
    exported: '저장했습니다: {path}', web: '웹 접속', webNote: '같은 네트워크의 웹 브라우저에서 열 수 있습니다. 아직 비밀번호가 없으므로 믿을 수 있는 네트워크에서 쓰세요.',
    about: '정보', version: '버전', license: '라이선스', device: '기기', tested: 'Lenovo Legion Go 2에서 개발하고 시험했습니다.',
    requires: 'Linux 스팀 게임 모드, InputPlumber, Decky Loader가 필요합니다.',
  },
  footer: {
    connected: '데몬에 연결됨', disconnected: '데몬에 연결할 수 없습니다.', refused: '데몬이 요청을 처리하지 못했습니다.',
    daemonError: '적용하지 못했습니다:', select: '선택', back: '뒤로',
  },
};
