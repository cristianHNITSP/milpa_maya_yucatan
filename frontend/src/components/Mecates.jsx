import MecateCard from './MecateCard';

const Mecates = ({ mecates = [] }) => (
    <>
        {mecates.map((m) => (
            <MecateCard key={m.id} mecate={m} />
        ))}
    </>
);

export default Mecates;
