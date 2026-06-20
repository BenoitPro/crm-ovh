import { useEffect, useMemo } from 'react';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import { styled } from '@linaria/react';
import { type RecordGqlOperationGqlRecordFields } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';
import { themeCssVariables } from 'twenty-ui/theme-constants';

import { useFindManyRecords } from '@/object-record/hooks/useFindManyRecords';

import '@xyflow/react/dist/style.css';

type PowerMapProps = {
  companyId: string;
};

type FullName = {
  firstName?: string | null;
  lastName?: string | null;
};

type PersonRecord = {
  __typename: string;
  avatarUrl?: string | null;
  id: string;
  name: FullName;
};

type ReportsToRecord = {
  __typename: string;
  id: string;
  name: FullName;
};

type StakeholderRecord = {
  __typename: string;
  accessLevel: string;
  id: string;
  influenceScore: number | null;
  meddicRole: string;
  notes: string | null;
  person: PersonRecord | null;
  reportsTo: ReportsToRecord | null;
};

type PowerMapNodeData = {
  accessLevel: string;
  influenceScore: number | null;
  meddicRole: string;
  name: string;
};

type PowerMapNode = Node<PowerMapNodeData, 'powerMapNode'>;
type PowerMapNodeProps = NodeProps<PowerMapNode>;

const NODE_WIDTH = 220;
const NODE_HEIGHT = 90;

const ACCESS_LEVEL_BACKGROUND_COLOR: Record<string, string> = {
  GREEN: themeCssVariables.tag.background.green,
  RED: themeCssVariables.tag.background.red,
  YELLOW: themeCssVariables.tag.background.yellow,
};

const ACCESS_LEVEL_BORDER_COLOR: Record<string, string> = {
  GREEN: themeCssVariables.tag.text.green,
  RED: themeCssVariables.tag.text.red,
  YELLOW: themeCssVariables.tag.text.yellow,
};

const recordGqlFields: RecordGqlOperationGqlRecordFields = {
  accessLevel: true,
  id: true,
  influenceScore: true,
  meddicRole: true,
  notes: true,
  person: {
    avatarUrl: true,
    id: true,
    name: true,
  },
  reportsTo: {
    id: true,
    name: true,
  },
};

const StyledContainer = styled.div`
  background: ${themeCssVariables.background.secondary};
  border: 1px solid ${themeCssVariables.border.color.medium};
  border-radius: ${themeCssVariables.border.radius.md};
  display: flex;
  flex-direction: column;
  height: 520px;
  margin-top: ${themeCssVariables.spacing[4]};
  overflow: hidden;
  position: relative;
`;

const StyledHeader = styled.div`
  align-items: center;
  border-bottom: 1px solid ${themeCssVariables.border.color.medium};
  display: flex;
  justify-content: space-between;
  padding: ${themeCssVariables.spacing[3]} ${themeCssVariables.spacing[4]};
`;

const StyledTitle = styled.h3`
  color: ${themeCssVariables.font.color.primary};
  font-size: ${themeCssVariables.font.size.md};
  font-weight: ${themeCssVariables.font.weight.medium};
  margin: 0;
`;

const StyledLegend = styled.div`
  align-items: center;
  display: flex;
  gap: ${themeCssVariables.spacing[3]};
`;

const StyledLegendItem = styled.div`
  align-items: center;
  display: flex;
  font-size: ${themeCssVariables.font.size.sm};
  gap: ${themeCssVariables.spacing[1]};
`;

const StyledLegendDot = styled.div<{ color: string }>`
  background: ${(props) => props.color};
  border-radius: 50%;
  height: 10px;
  width: 10px;
`;

const StyledFlowContainer = styled.div`
  flex: 1;
  position: relative;
`;

const StyledEmptyState = styled.div`
  align-items: center;
  color: ${themeCssVariables.font.color.light};
  display: flex;
  flex: 1;
  justify-content: center;
`;

const StyledNode = styled.div<{ backgroundColor: string; borderColor: string }>`
  background: ${(props) => props.backgroundColor};
  border: 2px solid ${(props) => props.borderColor};
  border-radius: ${themeCssVariables.border.radius.sm};
  display: flex;
  flex-direction: column;
  gap: ${themeCssVariables.spacing[1]};
  height: 100%;
  justify-content: center;
  padding: ${themeCssVariables.spacing[2]};
  width: 100%;
`;

const StyledNodeName = styled.div`
  color: ${themeCssVariables.font.color.primary};
  font-size: ${themeCssVariables.font.size.sm};
  font-weight: ${themeCssVariables.font.weight.medium};
  text-align: center;
`;

const StyledNodeMeta = styled.div`
  color: ${themeCssVariables.font.color.secondary};
  font-size: ${themeCssVariables.font.size.xs};
  text-align: center;
`;

const getDisplayName = (
  fullName: FullName | string | null | undefined,
): string => {
  if (!isDefined(fullName)) {
    return 'Unknown';
  }

  if (typeof fullName === 'string') {
    return fullName;
  }

  const firstName = fullName.firstName ?? '';
  const lastName = fullName.lastName ?? '';
  const displayName = `${firstName} ${lastName}`.trim();

  return displayName.length > 0 ? displayName : 'Unknown';
};

const getAccessLevelColors = (accessLevel?: string | null) => {
  const normalized = accessLevel?.toUpperCase() ?? '';

  return {
    background:
      ACCESS_LEVEL_BACKGROUND_COLOR[normalized] ??
      themeCssVariables.background.transparent.light,
    border:
      ACCESS_LEVEL_BORDER_COLOR[normalized] ??
      themeCssVariables.border.color.strong,
  };
};

const PowerMapNode = ({ data }: PowerMapNodeProps) => {
  const { background, border } = getAccessLevelColors(data.accessLevel);

  return (
    <StyledNode backgroundColor={background} borderColor={border}>
      <Handle position={Position.Top} type="target" />
      <StyledNodeName>{data.name}</StyledNodeName>
      <StyledNodeMeta>
        {data.meddicRole}
        {isDefined(data.influenceScore) && ` · ${data.influenceScore}/10`}
      </StyledNodeMeta>
      <Handle position={Position.Bottom} type="source" />
    </StyledNode>
  );
};

const nodeTypes = {
  powerMapNode: PowerMapNode,
};

const buildPeopleMap = (records: StakeholderRecord[]) => {
  const peopleById = new Map<string, PersonRecord>();

  records.forEach((record) => {
    if (isDefined(record.person)) {
      peopleById.set(record.person.id, record.person);
    }

    if (isDefined(record.reportsTo)) {
      if (!peopleById.has(record.reportsTo.id)) {
        peopleById.set(record.reportsTo.id, {
          __typename: 'Person',
          avatarUrl: null,
          id: record.reportsTo.id,
          name: record.reportsTo.name,
        });
      }
    }
  });

  return peopleById;
};

const buildGraphElements = (
  records: StakeholderRecord[],
): { edges: Edge[]; nodes: PowerMapNode[] } => {
  const peopleById = buildPeopleMap(records);

  const nodes: PowerMapNode[] = Array.from(peopleById.values()).map(
    (person) => ({
      data: {
        accessLevel: '',
        influenceScore: null,
        meddicRole: '',
        name: getDisplayName(person.name),
      },
      id: person.id,
      position: { x: 0, y: 0 },
      type: 'powerMapNode',
    }),
  );

  const nodeDataByPersonId = new Map<string, PowerMapNodeData>();

  records.forEach((record) => {
    if (!isDefined(record.person)) {
      return;
    }

    nodeDataByPersonId.set(record.person.id, {
      accessLevel: record.accessLevel,
      influenceScore: record.influenceScore,
      meddicRole: record.meddicRole,
      name: getDisplayName(record.person.name),
    });
  });

  nodes.forEach((node) => {
    const data = nodeDataByPersonId.get(node.id);

    if (isDefined(data)) {
      node.data = data;
    }
  });

  const edges: Edge[] = records
    .filter(
      (record) =>
        isDefined(record.person) &&
        isDefined(record.reportsTo) &&
        record.person.id !== record.reportsTo.id,
    )
    .map((record) => ({
      id: `edge-${record.id}`,
      source: record.person!.id,
      target: record.reportsTo!.id,
      type: 'smoothstep',
    }));

  return { edges, nodes };
};

const layoutNodes = (nodes: PowerMapNode[], edges: Edge[]): PowerMapNode[] => {
  const graph = new dagre.graphlib.Graph();

  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    nodesep: 40,
    rankdir: 'TB',
    ranksep: 100,
  });

  nodes.forEach((node) => {
    graph.setNode(node.id, { height: NODE_HEIGHT, width: NODE_WIDTH });
  });

  edges.forEach((edge) => {
    graph.setEdge(edge.source, edge.target);
  });

  dagre.layout(graph);

  return nodes.map((node) => {
    const graphNode = graph.node(node.id) as {
      x: number;
      y: number;
    };

    return {
      ...node,
      position: {
        x: graphNode.x - NODE_WIDTH / 2,
        y: graphNode.y - NODE_HEIGHT / 2,
      },
    };
  });
};

export const PowerMap = ({ companyId }: PowerMapProps) => {
  const { loading, records } = useFindManyRecords<StakeholderRecord>({
    filter: { companyId: { eq: companyId } },
    limit: 100,
    objectNameSingular: 'stakeholderLink',
    recordGqlFields,
  });

  const { edges: initialEdges, nodes: initialNodes } = useMemo(() => {
    const graphElements = buildGraphElements(records);

    return {
      edges: graphElements.edges,
      nodes: layoutNodes(graphElements.nodes, graphElements.edges),
    };
  }, [records]);

  const [nodes, setNodes, onNodesChange] =
    useNodesState<PowerMapNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialEdges, initialNodes, setEdges, setNodes]);

  const hasData = nodes.length > 0;

  return (
    <StyledContainer>
      <StyledHeader>
        <StyledTitle>Power Map</StyledTitle>
        <StyledLegend>
          <StyledLegendItem>
            <StyledLegendDot color={ACCESS_LEVEL_BORDER_COLOR.GREEN} />
            Vert
          </StyledLegendItem>
          <StyledLegendItem>
            <StyledLegendDot color={ACCESS_LEVEL_BORDER_COLOR.YELLOW} />
            Jaune
          </StyledLegendItem>
          <StyledLegendItem>
            <StyledLegendDot color={ACCESS_LEVEL_BORDER_COLOR.RED} />
            Rouge
          </StyledLegendItem>
        </StyledLegend>
      </StyledHeader>
      <StyledFlowContainer>
        {loading && <StyledEmptyState>Loading power map…</StyledEmptyState>}
        {!loading && !hasData && (
          <StyledEmptyState>
            No stakeholders mapped for this company.
          </StyledEmptyState>
        )}
        {!loading && hasData && (
          <ReactFlow
            edges={edges}
            fitView
            nodeTypes={nodeTypes}
            nodes={nodes}
            onEdgesChange={onEdgesChange}
            onNodesChange={onNodesChange}
          >
            <Background />
            <Controls />
          </ReactFlow>
        )}
      </StyledFlowContainer>
    </StyledContainer>
  );
};
