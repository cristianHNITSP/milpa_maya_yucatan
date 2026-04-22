(function () {
  'use strict';

  if (typeof joint === 'undefined') {
    // eslint-disable-next-line no-console
    console.error('[bpmn-components] joint no está definido. Carga JointJS primero.');
    return;
  }

  joint.shapes.bpmn = joint.shapes.bpmn || {};

  const FA = '"Font Awesome 6 Free", "Font Awesome 5 Free", FontAwesome, sans-serif';
  const SANS = 'Outfit, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const MONO = 'SFMono-Regular, Consolas, "Liberation Mono", monospace';

  const COLORS = {
    bg: 'var(--bg-card)',
    bgAlt: 'var(--bg-card2)',
    border: 'var(--border)',
    text: 'var(--text-primary)',
    muted: 'var(--text-secondary)',
    blue: 'var(--accent-blue)',
    green: 'var(--accent-green)',
    yellow: 'var(--accent-yellow)',
    orange: 'var(--accent-orange)',
    red: 'var(--accent-red)',
    purple: 'var(--accent-purple)'
  };

  const Pool = joint.dia.Element.define('bpmn.Pool', {
    size: { width: 1100, height: 380 },
    attrs: {
      body: {
        refWidth: '100%',
        refHeight: '100%',
        fill: 'rgba(88,166,255,0.03)',
        stroke: COLORS.blue,
        strokeWidth: 2,
        rx: 10,
        ry: 10
      },
      header: {
        refWidth: '100%',
        height: 40,
        fill: 'rgba(88,166,255,0.11)',
        stroke: COLORS.blue,
        strokeWidth: 1.5
      },
      title: {
        refX: 12,
        refY: 20,
        textAnchor: 'start',
        textVerticalAnchor: 'middle',
        fill: COLORS.text,
        fontSize: 13,
        fontWeight: 700,
        fontFamily: SANS,
        textWrap: {
          width: -24,
          height: 18,
          ellipsis: true
        }
      },
      subtitle: {
        refX: 12,
        refY: 34,
        textAnchor: 'start',
        textVerticalAnchor: 'middle',
        fill: COLORS.muted,
        fontSize: 10,
        fontFamily: SANS,
        textWrap: {
          width: -24,
          height: 14,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'rect', selector: 'body' },
      { tagName: 'rect', selector: 'header' },
      { tagName: 'text', selector: 'title' },
      { tagName: 'text', selector: 'subtitle' }
    ]
  });
  joint.shapes.bpmn.Pool = Pool;

  const Lane = joint.dia.Element.define('bpmn.Lane', {
    size: { width: 900, height: 84 },
    attrs: {
      body: {
        refWidth: '100%',
        refHeight: '100%',
        fill: 'rgba(22,27,34,0.1)',
        stroke: COLORS.border,
        strokeWidth: 1.8
      },
      rail: {
        width: 120,
        refHeight: '100%',
        fill: 'rgba(88,166,255,0.06)',
        stroke: COLORS.border,
        strokeWidth: 1.8
      },
      label: {
        refX: 60,
        refY: '38%',
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fill: COLORS.text,
        fontSize: 10,
        fontWeight: 700,
        fontFamily: SANS,
        textWrap: {
          width: 100,
          height: 30,
          ellipsis: true
        }
      },
      sublabel: {
        refX: 60,
        refY: '62%',
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fill: COLORS.muted,
        fontSize: 8.5,
        fontFamily: MONO,
        textWrap: {
          width: 100,
          height: 20,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'rect', selector: 'body' },
      { tagName: 'rect', selector: 'rail' },
      { tagName: 'text', selector: 'label' },
      { tagName: 'text', selector: 'sublabel' }
    ]
  });
  joint.shapes.bpmn.Lane = Lane;

  const EventBase = joint.dia.Element.define('bpmn.EventBase', {
    size: { width: 30, height: 30 },
    attrs: {
      outer: { cx: 15, cy: 15, rx: 14, ry: 14, fill: COLORS.bg, stroke: COLORS.blue, strokeWidth: 1.5 },
      inner: { cx: 15, cy: 15, rx: 11, ry: 11, fill: 'none', stroke: 'none', strokeWidth: 1 },
      icon: {
        x: 15,
        y: 17,
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fill: COLORS.blue,
        fontSize: 11,
        fontFamily: FA,
        fontWeight: 900
      },
      label: {
        x: 15,
        y: 38,
        textAnchor: 'middle',
        fill: COLORS.text,
        fontSize: 8.5,
        fontFamily: SANS,
        fontWeight: 600,
        textWrap: {
          width: 80,
          height: 25,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'ellipse', selector: 'outer' },
      { tagName: 'ellipse', selector: 'inner' },
      { tagName: 'text', selector: 'icon' },
      { tagName: 'text', selector: 'label' }
    ]
  });

  const StartEvent = EventBase.define('bpmn.StartEvent', {
    attrs: {
      outer: { stroke: COLORS.green, strokeWidth: 2, fill: 'rgba(63,185,80,0.12)' },
      inner: { stroke: 'none', fill: 'none' },
      icon: { text: '' }
    }
  });
  const EndEvent = EventBase.define('bpmn.EndEvent', {
    attrs: {
      outer: { stroke: COLORS.red, strokeWidth: 3.5, fill: 'rgba(248,81,73,0.08)' },
      inner: { stroke: 'none', fill: 'none' },
      icon: { text: '' }
    }
  });
  const MessageEvent = EventBase.define('bpmn.MessageEvent', {
    attrs: {
      outer: { stroke: COLORS.blue, strokeWidth: 2, fill: 'rgba(88,166,255,0.1)' },
      inner: { stroke: COLORS.blue, fill: 'none' },
      icon: { text: '\uf0e0', fill: COLORS.blue }
    }
  });
  const TimerEvent = EventBase.define('bpmn.TimerEvent', {
    attrs: {
      outer: { stroke: COLORS.yellow, strokeWidth: 2, fill: 'rgba(227,179,65,0.11)' },
      inner: { stroke: COLORS.yellow, fill: 'none' },
      icon: { text: '\uf017', fill: COLORS.yellow }
    }
  });
  const ErrorEvent = EventBase.define('bpmn.ErrorEvent', {
    attrs: {
      outer: { stroke: COLORS.red, strokeWidth: 2, fill: 'rgba(248,81,73,0.09)' },
      inner: { stroke: COLORS.red, fill: 'none' },
      icon: { text: '\uf071', fill: COLORS.red }
    }
  });

  joint.shapes.bpmn.StartEvent = StartEvent;
  joint.shapes.bpmn.EndEvent = EndEvent;
  joint.shapes.bpmn.MessageEvent = MessageEvent;
  joint.shapes.bpmn.TimerEvent = TimerEvent;
  joint.shapes.bpmn.ErrorEvent = ErrorEvent;

  const GatewayBase = joint.dia.Element.define('bpmn.GatewayBase', {
    size: { width: 56, height: 56 },
    attrs: {
      diamond: {
        points: '28,2 54,28 28,54 2,28',
        fill: COLORS.bg,
        stroke: COLORS.blue,
        strokeWidth: 2
      },
      symbol: {
        x: 28,
        y: 31,
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fill: COLORS.blue,
        fontSize: 20,
        fontWeight: 800,
        fontFamily: SANS
      },
      label: {
        x: 28,
        y: 72,
        textAnchor: 'middle',
        fill: COLORS.text,
        fontSize: 9,
        fontFamily: SANS,
        fontWeight: 600,
        textWrap: {
          width: 100,
          height: 30,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'polygon', selector: 'diamond' },
      { tagName: 'text', selector: 'symbol' },
      { tagName: 'text', selector: 'label' }
    ]
  });

  const ExclusiveGateway = GatewayBase.define('bpmn.ExclusiveGateway', {
    attrs: { symbol: { text: 'X', fill: COLORS.orange }, diamond: { stroke: COLORS.orange } }
  });
  const ParallelGateway = GatewayBase.define('bpmn.ParallelGateway', {
    attrs: { symbol: { text: '+', fill: COLORS.green }, diamond: { stroke: COLORS.green } }
  });
  const InclusiveGateway = GatewayBase.define('bpmn.InclusiveGateway', {
    attrs: { symbol: { text: 'O', fill: COLORS.purple }, diamond: { stroke: COLORS.purple } }
  });

  joint.shapes.bpmn.ExclusiveGateway = ExclusiveGateway;
  joint.shapes.bpmn.ParallelGateway = ParallelGateway;
  joint.shapes.bpmn.InclusiveGateway = InclusiveGateway;

  const TaskBase = joint.dia.Element.define('bpmn.TaskBase', {
    size: { width: 160, height: 56 },
    attrs: {
      body: {
        refWidth: '100%',
        refHeight: '100%',
        fill: COLORS.bgAlt,
        stroke: COLORS.border,
        strokeWidth: 1.2,
        rx: 6,
        ry: 6
      },
      iconBox: {
        width: 30,
        refHeight: '100%',
        fill: 'rgba(88,166,255,0.12)',
        stroke: COLORS.border,
        strokeWidth: 1,
        rx: 6,
        ry: 6
      },
      icon: {
        x: 15,
        y: 28,
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fill: COLORS.blue,
        fontSize: 11,
        fontFamily: FA,
        fontWeight: 900
      },
      label: {
        x: 38,
        y: 20,
        textAnchor: 'start',
        fill: COLORS.text,
        fontSize: 10,
        fontWeight: 600,
        fontFamily: SANS,
        textWrap: {
          width: 110,
          height: 26,
          ellipsis: true
        }
      },
      sublabel: {
        x: 38,
        y: 38,
        textAnchor: 'start',
        fill: COLORS.muted,
        fontSize: 7.5,
        fontFamily: MONO,
        textWrap: {
          width: 110,
          height: 14,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'rect', selector: 'body' },
      { tagName: 'rect', selector: 'iconBox' },
      { tagName: 'text', selector: 'icon' },
      { tagName: 'text', selector: 'label' },
      { tagName: 'text', selector: 'sublabel' }
    ]
  });

  function defineTask(name, icon, strokeColor) {
    const Shape = TaskBase.define(`bpmn.${name}`, {
      attrs: {
        body: { stroke: strokeColor || COLORS.border },
        icon: { text: icon, fill: strokeColor || COLORS.blue },
        iconBox: { fill: 'rgba(88,166,255,0.12)' }
      }
    });
    joint.shapes.bpmn[name] = Shape;
    return Shape;
  }

  const Task = defineTask('Task', '\uf0ae', COLORS.blue);
  const UserTask = defineTask('UserTask', '\uf007', COLORS.green);
  const ServiceTask = defineTask('ServiceTask', '\uf085', COLORS.orange);
  const ScriptTask = defineTask('ScriptTask', '\uf121', COLORS.purple);
  const ManualTask = defineTask('ManualTask', '\uf256', COLORS.yellow);
  const CallActivity = defineTask('CallActivity', '\uf2f1', COLORS.red);
  const SendTask = defineTask('SendTask', '\uf1d8', COLORS.blue);
  const ReceiveTask = defineTask('ReceiveTask', '\uf0e0', COLORS.blue);

  const DataStore = joint.dia.Element.define('bpmn.DataStore', {
    size: { width: 120, height: 68 },
    attrs: {
      top: { cx: 60, cy: 12, rx: 54, ry: 9, fill: 'rgba(188,140,255,0.18)', stroke: COLORS.purple, strokeWidth: 1.2 },
      body: { x: 6, y: 12, width: 108, height: 44, fill: 'rgba(188,140,255,0.12)', stroke: COLORS.purple, strokeWidth: 1.2 },
      bottom: { cx: 60, cy: 56, rx: 54, ry: 9, fill: 'rgba(188,140,255,0.18)', stroke: COLORS.purple, strokeWidth: 1.2 },
      label: {
        x: 60,
        y: 34,
        textAnchor: 'middle',
        fill: COLORS.text,
        fontSize: 9,
        fontWeight: 600,
        fontFamily: SANS,
        textWrap: {
          width: 90,
          height: 24,
          ellipsis: true
        }
      },
      sublabel: {
        x: 60,
        y: 46,
        textAnchor: 'middle',
        fill: COLORS.muted,
        fontSize: 7,
        fontFamily: MONO,
        textWrap: {
          width: 90,
          height: 14,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'ellipse', selector: 'top' },
      { tagName: 'rect', selector: 'body' },
      { tagName: 'ellipse', selector: 'bottom' },
      { tagName: 'text', selector: 'label' },
      { tagName: 'text', selector: 'sublabel' }
    ]
  });
  joint.shapes.bpmn.DataStore = DataStore;

  const DataObject = joint.dia.Element.define('bpmn.DataObject', {
    size: { width: 100, height: 72 },
    attrs: {
      page: { x: 2, y: 2, width: 96, height: 58, rx: 5, ry: 5, fill: 'rgba(88,166,255,0.12)', stroke: COLORS.blue, strokeWidth: 1.2 },
      fold: { d: 'M76 2 L98 2 L98 24', fill: 'none', stroke: COLORS.blue, strokeWidth: 1.0 },
      label: {
        x: 50,
        y: 38,
        textAnchor: 'middle',
        fill: COLORS.text,
        fontSize: 8.5,
        fontWeight: 600,
        fontFamily: SANS,
        textWrap: {
          width: 80,
          height: 22,
          ellipsis: true
        }
      },
      sublabel: {
        x: 50,
        y: 50,
        textAnchor: 'middle',
        fill: COLORS.muted,
        fontSize: 7.5,
        fontFamily: MONO,
        textWrap: {
          width: 80,
          height: 14,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'rect', selector: 'page' },
      { tagName: 'path', selector: 'fold' },
      { tagName: 'text', selector: 'label' },
      { tagName: 'text', selector: 'sublabel' }
    ]
  });
  joint.shapes.bpmn.DataObject = DataObject;

  const TextAnnotation = joint.dia.Element.define('bpmn.TextAnnotation', {
    size: { width: 180, height: 80 },
    attrs: {
      bracket: { d: 'M4 2 L4 78 L10 78', fill: 'none', stroke: COLORS.yellow, strokeWidth: 2 },
      label: {
        x: 14,
        y: 20,
        textAnchor: 'start',
        fill: COLORS.text,
        fontSize: 10,
        fontWeight: 600,
        fontFamily: SANS,
        textWrap: {
          width: 160,
          height: 60,
          ellipsis: true
        }
      }
    }
  }, {
    markup: [
      { tagName: 'path', selector: 'bracket' },
      { tagName: 'text', selector: 'label' }
    ]
  });
  joint.shapes.bpmn.TextAnnotation = TextAnnotation;

  const SequenceFlow = joint.shapes.standard.Link.define('bpmn.SequenceFlow', {
    attrs: {
      line: {
        stroke: COLORS.blue,
        strokeWidth: 2,
        targetMarker: { type: 'path', d: 'M 12 -6 0 0 12 6 z' },
        sourceMarker: null
      }
    },
    connector: { name: 'rounded' },
    router: { name: 'manhattan', args: { padding: 16 } }
  });
  const MessageFlow = joint.shapes.standard.Link.define('bpmn.MessageFlow', {
    attrs: {
      line: {
        stroke: COLORS.orange,
        strokeWidth: 1.7,
        strokeDasharray: '6,4',
        targetMarker: { type: 'path', d: 'M 12 -6 0 0 12 6 z', fill: 'none' },
        sourceMarker: { type: 'circle', r: 3 }
      }
    },
    connector: { name: 'rounded' },
    router: { name: 'manhattan', args: { padding: 14 } }
  });
  const Association = joint.shapes.standard.Link.define('bpmn.Association', {
    attrs: {
      line: {
        stroke: COLORS.muted,
        strokeWidth: 1.2,
        strokeDasharray: '2,3',
        sourceMarker: null,
        targetMarker: null
      }
    },
    connector: { name: 'rounded' },
    router: { name: 'normal' }
  });
  joint.shapes.bpmn.SequenceFlow = SequenceFlow;
  joint.shapes.bpmn.MessageFlow = MessageFlow;
  joint.shapes.bpmn.Association = Association;

  const TYPE_REGISTRY = {
    pool: Pool,
    lane: Lane,
    startEvent: StartEvent,
    endEvent: EndEvent,
    messageEvent: MessageEvent,
    timerEvent: TimerEvent,
    errorEvent: ErrorEvent,
    exclusiveGateway: ExclusiveGateway,
    parallelGateway: ParallelGateway,
    inclusiveGateway: InclusiveGateway,
    task: Task,
    userTask: UserTask,
    serviceTask: ServiceTask,
    scriptTask: ScriptTask,
    manualTask: ManualTask,
    callActivity: CallActivity,
    sendTask: SendTask,
    receiveTask: ReceiveTask,
    dataStore: DataStore,
    dataObject: DataObject,
    textAnnotation: TextAnnotation
  };

  const LINK_REGISTRY = {
    sequenceFlow: SequenceFlow,
    messageFlow: MessageFlow,
    association: Association
  };

  const TASK_TYPES = new Set([
    'task',
    'userTask',
    'serviceTask',
    'scriptTask',
    'manualTask',
    'callActivity',
    'sendTask',
    'receiveTask'
  ]);

  const BACKGROUND_TYPES = new Set(['pool', 'lane']);

  const LABEL_SELECTORS = {
    pool: 'title',
    lane: 'label',
    startEvent: 'label',
    endEvent: 'label',
    messageEvent: 'label',
    timerEvent: 'label',
    errorEvent: 'label',
    exclusiveGateway: 'label',
    parallelGateway: 'label',
    inclusiveGateway: 'label',
    task: 'label',
    userTask: 'label',
    serviceTask: 'label',
    scriptTask: 'label',
    manualTask: 'label',
    callActivity: 'label',
    sendTask: 'label',
    receiveTask: 'label',
    dataStore: 'label',
    dataObject: 'label',
    textAnnotation: 'label'
  };

  const SUBLABEL_SELECTORS = {
    pool: 'subtitle',
    lane: 'sublabel',
    task: 'sublabel',
    userTask: 'sublabel',
    serviceTask: 'sublabel',
    scriptTask: 'sublabel',
    manualTask: 'sublabel',
    callActivity: 'sublabel',
    sendTask: 'sublabel',
    receiveTask: 'sublabel',
    dataStore: 'sublabel',
    dataObject: 'sublabel'
  };

  function defaultName(type) {
    return type.replace(/([A-Z])/g, ' $1').replace(/^./, function (s) { return s.toUpperCase(); });
  }

  function create(type, options) {
    const opts = options || {};
    const Shape = TYPE_REGISTRY[type];
    if (!Shape) {
      throw new Error('Tipo BPMN no soportado: ' + type);
    }

    const cell = new Shape();

    if (opts.position) {
      cell.position(opts.position.x, opts.position.y);
    }
    if (opts.size) {
      cell.resize(opts.size.width, opts.size.height);
    }

    const labelSelector = LABEL_SELECTORS[type];
    if (labelSelector) {
      cell.attr(labelSelector + '/text', opts.label || defaultName(type));
    }
    const sublabelSelector = SUBLABEL_SELECTORS[type];
    if (sublabelSelector && opts.sublabel) {
      cell.attr(sublabelSelector + '/text', opts.sublabel);
    }

    const meta = Object.assign({
      id: opts.id || type + '-' + Date.now(),
      bpmnType: type,
      name: opts.label || defaultName(type)
    }, opts.meta || {});

    cell.set('bpmn', meta);
    return cell;
  }

  function connect(type, source, target, options) {
    const opts = options || {};
    const Link = LINK_REGISTRY[type];
    if (!Link) {
      throw new Error('Tipo de enlace BPMN no soportado: ' + type);
    }
    const sourceId = typeof source === 'string' ? source : source.id;
    const targetId = typeof target === 'string' ? target : target.id;

    const link = new Link({
      source: { id: sourceId },
      target: { id: targetId }
    });

    if (opts.label) {
      link.labels([{
        position: 0.5,
        attrs: {
          text: {
            text: opts.label,
            fill: COLORS.text,
            fontSize: 10,
            fontFamily: MONO,
            fontWeight: 700
          },
          rect: {
            fill: COLORS.bg,
            stroke: COLORS.border,
            strokeWidth: 1,
            rx: 3,
            ry: 3
          }
        }
      }]);
    }

    const meta = Object.assign({
      id: opts.id || type + '-' + Date.now(),
      bpmnType: type,
      name: opts.label || defaultName(type)
    }, opts.meta || {});
    link.set('bpmn', meta);
    return link;
  }

  function isTaskCell(cell) {
    const meta = cell.get('bpmn') || {};
    return TASK_TYPES.has(meta.bpmnType);
  }

  function isBackgroundCell(cell) {
    const meta = cell.get('bpmn') || {};
    return BACKGROUND_TYPES.has(meta.bpmnType);
  }

  window.SIGRIEGO_BPMN = {
    create: create,
    connect: connect,
    isTaskCell: isTaskCell,
    isBackgroundCell: isBackgroundCell,
    TASK_TYPES: TASK_TYPES,
    BACKGROUND_TYPES: BACKGROUND_TYPES,
    TYPE_REGISTRY: TYPE_REGISTRY,
    LINK_REGISTRY: LINK_REGISTRY
  };
})();
