import React from 'react';
import AppLayout from '../components/AppLayout';
import Mecates from '../components/Mecates';
import { mecates } from './data/mecates.data';

const MiParcelaPage = () => (
    <AppLayout title="Mis Parcelas">
        <Mecates mecates={mecates} />
    </AppLayout>
);

export default MiParcelaPage;
